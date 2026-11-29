// Photo -> pixel art pet sprite sheet. Pure JS, runs offline.
// Output follows the pet pack format in README.md (manifest.json + sheet.png).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { PNG } = require('pngjs');
const jpeg = require('jpeg-js');

const CELL = 64;      // frame size in the sheet
const PIX = 44;       // max sprite size inside a frame (outline included)
const COLORS = 20;    // palette size
const OUTLINE = [30, 22, 30];

// ---------- image io ----------

function decode(file) {
  return decodeBuffer(fs.readFileSync(file));
}

function decodeBuffer(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) {
    const p = PNG.sync.read(buf);
    return { w: p.width, h: p.height, d: new Uint8Array(p.data) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const j = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2048 });
    return orient({ w: j.width, h: j.height, d: j.data }, exifOrientation(buf));
  }
  throw new Error('Please use a PNG or JPG photo.');
}

function encodePng(img) {
  const p = new PNG({ width: img.w, height: img.h });
  p.data = Buffer.from(img.d);
  return PNG.sync.write(p);
}

function writePng(img, file) {
  fs.writeFileSync(file, encodePng(img));
}

const blank = (w, h) => ({ w, h, d: new Uint8Array(w * h * 4) });

// phone photos store rotation in EXIF; apply it so the pet isn't sideways
function exifOrientation(buf) {
  let i = 2;
  while (i < buf.length - 10) {
    if (buf[i] !== 0xff) return 1;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker === 0xe1 && buf.toString('ascii', i + 4, i + 8) === 'Exif') {
      const t = i + 10;
      const le = buf.toString('ascii', t, t + 2) === 'II';
      const r16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const r32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      const ifd = t + r32(t + 4);
      const n = r16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (r16(e) === 0x0112) return r16(e + 8);
      }
      return 1;
    }
    if (marker === 0xda) return 1;
    i += 2 + len;
  }
  return 1;
}

function orient(img, o) {
  if (!o || o === 1 || o > 8) return img;
  const { w, h, d } = img;
  const W = o >= 5 ? h : w, H = o >= 5 ? w : h;
  const out = blank(W, H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let nx = x, ny = y;
    switch (o) {
      case 2: nx = w - 1 - x; break;
      case 3: nx = w - 1 - x; ny = h - 1 - y; break;
      case 4: ny = h - 1 - y; break;
      case 5: nx = y; ny = x; break;
      case 6: nx = h - 1 - y; ny = x; break;
      case 7: nx = h - 1 - y; ny = w - 1 - x; break;
      case 8: nx = y; ny = w - 1 - x; break;
    }
    const s = (y * w + x) * 4, t = (ny * W + nx) * 4;
    out.d[t] = d[s]; out.d[t + 1] = d[s + 1]; out.d[t + 2] = d[s + 2]; out.d[t + 3] = d[s + 3];
  }
  return out;
}

// area average downscale, alpha weighted
function downscale(img, W, H) {
  const { w, h, d } = img;
  const out = blank(W, H);
  for (let Y = 0; Y < H; Y++) {
    const y0 = Math.floor((Y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((Y + 1) * h) / H));
    for (let X = 0; X < W; X++) {
      const x0 = Math.floor((X * w) / W), x1 = Math.max(x0 + 1, Math.floor(((X + 1) * w) / W));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4, al = d[i + 3];
        r += d[i] * al; g += d[i + 1] * al; b += d[i + 2] * al; a += al; n++;
      }
      const o = (Y * W + X) * 4;
      if (a > 0) { out.d[o] = r / a; out.d[o + 1] = g / a; out.d[o + 2] = b / a; }
      out.d[o + 3] = a / n;
    }
  }
  return out;
}

function fit(img, max) {
  const k = Math.min(1, max / Math.max(img.w, img.h));
  return k < 1 ? downscale(img, Math.max(1, Math.round(img.w * k)), Math.max(1, Math.round(img.h * k))) : img;
}

// ---------- background removal ----------

function hasTransparency(img) {
  let n = 0;
  for (let i = 3; i < img.d.length; i += 4) if (img.d[i] < 128) n++;
  return n > img.w * img.h * 0.05;
}

// Uses rembg (pip install "rembg[cpu]") when it's installed: best quality, still local.
// Tries the rembg command, then python itself (pip's Scripts folder often isn't on PATH on Windows).
// u2net: 176MB model, a few hundred MB of RAM. rembg's newer default can need several GB.
const REMBG_PY = 'import sys; from rembg import remove, new_session; from PIL import Image; remove(Image.open(sys.argv[1]), session=new_session("u2net")).save(sys.argv[2])';
function tryRembg(img) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpaw-'));
  const inp = path.join(dir, 'in.png'), out = path.join(dir, 'out.png');
  const attempts = [
    ['rembg', ['i', '-m', 'u2net', inp, out]],
    ['python', ['-c', REMBG_PY, inp, out]],
    ['python3', ['-c', REMBG_PY, inp, out]],
    ['py', ['-3', '-c', REMBG_PY, inp, out]],
  ];
  try {
    writePng(img, inp);
    for (const [cmd, args] of attempts) {
      try {
        const r = spawnSync(cmd, args, { timeout: 300000, windowsHide: true });
        if (r.status === 0 && fs.existsSync(out)) return decode(out);
      } catch { /* try the next one */ }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return null;
}

const CUTOUT_HELP = "Couldn't cut your pet out of this photo (the background is too close to its colors).\n\n"
  + 'Fix: install the background remover once, then try again:\n    pip install "rembg[cpu]"\n\n'
  + 'Or use a photo with a plain background, or a PNG with the background already removed.';

// the flood fill fallback fails quietly on busy or same colored backgrounds: catch the obvious cases
function checkCutout(img) {
  let n = 0, x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.d[(y * img.w + x) * 4 + 3] < 128) continue;
    n++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const cx = img.w / 2, cy = img.h / 2;
  const coversCenter = x0 <= cx && cx <= x1 && y0 <= cy && cy <= y1;
  if (n < img.w * img.h * 0.08 || n > img.w * img.h * 0.92 || !coversCenter) throw new Error(CUTOUT_HELP);
  return img;
}

// Fallback: magic wand from the borders. Works for plain or soft backgrounds.
function floodRemove(img, tol = 26) {
  const { w, h, d } = img;
  const bg = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => { const i = y * w + x; if (!bg[i]) { bg[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  const near = (a, b) => {
    const dr = d[a * 4] - d[b * 4], dg = d[a * 4 + 1] - d[b * 4 + 1], db = d[a * 4 + 2] - d[b * 4 + 2];
    return dr * dr + dg * dg + db * db < tol * tol;
  };
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i / w) | 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!bg[j] && near(i, j)) { bg[j] = 1; stack.push(j); }
    }
  }
  const out = { w, h, d: new Uint8Array(d) };
  for (let i = 0; i < w * h; i++) if (bg[i]) out.d[i * 4 + 3] = 0;
  return keepLargestBlob(out);
}

function keepLargestBlob(img) {
  const { w, h, d } = img;
  const label = new Int32Array(w * h);
  let best = 0, bestSize = 0, next = 0;
  for (let s = 0; s < w * h; s++) {
    if (label[s] || d[s * 4 + 3] < 128) continue;
    next++;
    let size = 0;
    const stack = [s];
    label[s] = next;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0;
      size++;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!label[j] && d[j * 4 + 3] >= 128) { label[j] = next; stack.push(j); }
      }
    }
    if (size > bestSize) { bestSize = size; best = next; }
  }
  for (let i = 0; i < w * h; i++) if (label[i] !== best) d[i * 4 + 3] = 0;
  return img;
}

// ---------- pixel art ----------

function crop(img) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.d[(y * img.w + x) * 4 + 3] >= 128) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) throw new Error("Couldn't find the pet in that photo. Try one with a plainer background.");
  const out = blank(x1 - x0 + 1, y1 - y0 + 1);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    const s = ((y + y0) * img.w + x + x0) * 4, t = (y * out.w + x) * 4;
    for (let k = 0; k < 4; k++) out.d[t + k] = img.d[s + k];
  }
  return out;
}

function punch(img) { // lift dark pets, saturation + contrast, and hard alpha
  const d = img.d;
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] >= 128) { sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++; }
  }
  const mean = n ? sum / n : 128;
  // a black cat averages ~30: brighten so fur shading and eyes survive the outline and palette
  const gamma = mean < 75 ? Math.log(55 / 255) / Math.log(Math.max(mean, 8) / 255) : 1;
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = d[i + 3] >= 128 ? 255 : 0;
    if (gamma !== 1) for (let k = 0; k < 3; k++) d[i + k] = 255 * Math.pow(d[i + k] / 255, gamma);
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    for (let k = 0; k < 3; k++) {
      let v = l + (d[i + k] - l) * (gamma !== 1 ? 0.7 : 1.35);   // saturation (dark fur: calm the brown noise)
      v = (v - 128) * (gamma !== 1 ? 1.25 : 1.12) + 128;   // contrast
      d[i + k] = Math.max(0, Math.min(255, v));
    }
  }
}

function quantize(img, k) {
  const px = [];
  for (let i = 0; i < img.d.length; i += 4) if (img.d[i + 3]) px.push([img.d[i], img.d[i + 1], img.d[i + 2]]);
  if (!px.length) return;
  const boxes = [px];
  while (boxes.length < k) {
    let bi = -1, best = 0, ch = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let mn = 255, mx = 0;
        for (const p of b) { if (p[c] < mn) mn = p[c]; if (p[c] > mx) mx = p[c]; }
        if (mx - mn > best) { best = mx - mn; bi = i; ch = c; }
      }
    });
    if (bi < 0) break;
    const b = boxes[bi].sort((p, q) => p[ch] - q[ch]);
    boxes.splice(bi, 1, b.slice(0, b.length >> 1), b.slice(b.length >> 1));
  }
  const pal = boxes.map((b) => [0, 1, 2].map((c) => Math.round(b.reduce((s, p) => s + p[c], 0) / b.length)));
  for (let i = 0; i < img.d.length; i += 4) {
    if (!img.d[i + 3]) continue;
    let bd = Infinity, bc = pal[0];
    for (const c of pal) {
      const dd = (c[0] - img.d[i]) ** 2 + (c[1] - img.d[i + 1]) ** 2 + (c[2] - img.d[i + 2]) ** 2;
      if (dd < bd) { bd = dd; bc = c; }
    }
    img.d[i] = bc[0]; img.d[i + 1] = bc[1]; img.d[i + 2] = bc[2];
  }
}

function outline(img) {
  const out = blank(img.w + 2, img.h + 2);
  const at = (x, y) => x >= 0 && y >= 0 && x < img.w && y < img.h && img.d[(y * img.w + x) * 4 + 3] > 0;
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    const t = (y * out.w + x) * 4;
    if (at(x - 1, y - 1)) {
      const s = ((y - 1) * img.w + x - 1) * 4;
      for (let k = 0; k < 4; k++) out.d[t + k] = img.d[s + k];
      continue;
    }
    let edge = false;
    for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x - 1 + dx, y - 1 + dy)) { edge = true; break; }
    if (edge) { out.d[t] = OUTLINE[0]; out.d[t + 1] = OUTLINE[1]; out.d[t + 2] = OUTLINE[2]; out.d[t + 3] = 255; }
  }
  return out;
}

function photoToSprite(file) {
  let img = fit(decode(file), 512);
  if (!hasTransparency(img)) img = tryRembg(img) || checkCutout(floodRemove(img));
  img = fit(crop(img), PIX - 2);
  punch(img);
  quantize(img, COLORS);
  return outline(img);
}

// ---------- sprite sheet ----------

// tiny overlay stamps: chars map to colors
const STAMPS = {
  heart: ['.r.r.', 'rrrrr', 'rrrrr', '.rrr.', '..r..'],
  sparkle: ['..y..', '..y..', 'yyyyy', '..y..', '..y..'],
  wave: ['b...', '.b..', '..b.', '..b.', '.b..', 'b...'],
  tear: ['c', 'c', 'c'],
};
const STAMP_COLORS = { r: [235, 64, 96], y: [255, 214, 64], b: [60, 60, 70], c: [90, 170, 255], o: OUTLINE };

// every animation the runtime knows. a frame = transform of the base sprite + optional stamps
// sx/sy scale (negative flips), dx/dy offset, shear leans the top, dark dims it
const ANIMS = [
  ['idle', 5, [{}, { sx: 1.02, sy: 0.98 }, { sx: 1.04, sy: 0.96 }, { sx: 1.02, sy: 0.98 }]],
  ['walk', 8, [{ sx: 1.08, sy: 0.9 }, { dy: -3 }, { dy: -4, sx: 0.95, sy: 1.05 }, { dy: -2 }]],
  ['sit', 2, [{ sx: 1.08, sy: 0.86 }, { sx: 1.1, sy: 0.84 }]],
  ['sleep', 1.5, [{ sx: 1.16, sy: 0.7, dark: 1 }, { sx: 1.18, sy: 0.68, dark: 1 }]],
  ['wave', 6, [{ shear: 0.16, st: [['wave', 0.58, 0.1]] }, { shear: 0.06 }, { shear: -0.16, st: [['wave', 0.58, 0.1]] }, { shear: -0.06 }]],
  ['smile', 6, [{ st: [['heart', 0, -7]] }, { dy: -2, sy: 1.04, st: [['heart', 0, -8]] }, { dy: -3, st: [['heart', 0, -9]] }, { dy: -1, st: [['sparkle', 0.4, -6], ['sparkle', -0.4, -4]] }]],
  ['cry', 6, [0, 1, 2, 1].map((p, i) => ({ dx: i % 2 ? 1 : -1, sy: 0.95, st: [['tear', -0.18, 0.4 + p * 0.06], ['tear', 0.18, 0.4 + p * 0.06]] }))],
  ['dragged', 4, [{ sx: 0.9, sy: 1.12, shear: 0.12 }, { sx: 0.9, sy: 1.12, shear: -0.12 }]],
  ['fall', 1, [{ sx: 0.92, sy: 1.1 }, { sx: 1.16, sy: 0.82 }]],
  ['play', 10, [1, 0.5, -0.5, -1, -0.5, 0.5].map((sx, i) => ({ sx, dy: -[0, 3, 5, 5, 3, 0][i] }))],
];

function drawFrame(sheet, cx, cy, spr, f) {
  const sx = f.sx ?? 1, sy = f.sy ?? 1, shear = f.shear ?? 0;
  const ax = cx + CELL / 2 + (f.dx ?? 0), ay = cy + CELL - 1 + (f.dy ?? 0);
  for (let Y = cy; Y < cy + CELL; Y++) for (let X = cx; X < cx + CELL; X++) {
    const v = Y + 0.5 - ay;                 // negative = above ground
    const u = X + 0.5 - ax + shear * v;     // lean the top
    const srcX = Math.floor(u / sx + spr.w / 2), srcY = Math.floor(spr.h + v / sy);
    if (srcX < 0 || srcY < 0 || srcX >= spr.w || srcY >= spr.h) continue;
    const s = (srcY * spr.w + srcX) * 4;
    if (!spr.d[s + 3]) continue;
    const t = (Y * sheet.w + X) * 4, k = f.dark ? 0.72 : 1;
    sheet.d[t] = spr.d[s] * k; sheet.d[t + 1] = spr.d[s + 1] * k; sheet.d[t + 2] = spr.d[s + 2] * k; sheet.d[t + 3] = 255;
  }
  // stamps: position relative to sprite box (x: -0.5..0.5 of width, y: 0 top..1 bottom, or px above if y < 0)
  const top = ay - spr.h * Math.abs(sy), wide = spr.w * Math.abs(sx);
  for (const [name, rx, ry] of f.st || []) {
    const st = STAMPS[name];
    const ox = Math.round(ax + rx * wide - st[0].length / 2);
    const oy = Math.round(ry < 0 ? top + ry - st.length / 2 : top + ry * spr.h * Math.abs(sy));
    st.forEach((row, yy) => [...row].forEach((ch, xx) => {
      const c = STAMP_COLORS[ch];
      const X = ox + xx, Y = oy + yy;
      if (!c || X < cx || Y < cy || X >= cx + CELL || Y >= cy + CELL) return;
      const t = (Y * sheet.w + X) * 4;
      sheet.d[t] = c[0]; sheet.d[t + 1] = c[1]; sheet.d[t + 2] = c[2]; sheet.d[t + 3] = 255;
    }));
  }
}

function buildPet(sprite, outDir, name) {
  const cols = Math.max(...ANIMS.map((a) => a[2].length));
  const sheet = blank(cols * CELL, ANIMS.length * CELL);
  const animations = {};
  ANIMS.forEach(([anim, fps, frames], row) => {
    frames.forEach((f, col) => drawFrame(sheet, col * CELL, row * CELL, sprite, f));
    animations[anim] = { row, frames: frames.length, fps };
  });
  fs.mkdirSync(outDir, { recursive: true });
  writePng(sheet, path.join(outDir, 'sheet.png'));
  writePng(sprite, path.join(outDir, 'sprite.png'));
  const manifest = { format: 'pixpaw-pet/1', name, cell: CELL, facing: 'right', animations };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

function generate(photo, outDir, name) {
  return buildPet(photoToSprite(photo), outDir, name);
}

module.exports = {
  generate, buildPet, photoToSprite, decode, decodeBuffer, encodePng, writePng,
  downscale, fit, crop, blank, hasTransparency, tryRembg, CELL, PIX,
};
