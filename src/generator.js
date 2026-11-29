// Photo -> pixel art pet sprite sheet. Pure JS, runs offline.
// Output follows the pet pack format in README.md (manifest.json + sheet.png).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  blank,
  decode,
  writePng,
  fit,
  hasTransparency,
  bbox,
  cropTo,
  outline,
  medianCut,
  lockPalette,
  OUTLINE,
} = require('./image');

const CELL = 64; // frame size in the sheet
const PIX = 44; // max sprite size inside a frame (outline included)
const COLORS = 20; // palette size

// ---------- background removal ----------

// Uses rembg (pip install "rembg[cpu]") when it's installed: best quality, still local.
// Tries the rembg command, then python itself (pip's Scripts folder often isn't on PATH on Windows).
// u2net: 176MB model, a few hundred MB of RAM. rembg's newer default can need several GB.
const REMBG_PY =
  'import sys; from rembg import remove, new_session; from PIL import Image; remove(Image.open(sys.argv[1]), session=new_session("u2net")).save(sys.argv[2])';
function tryRembg(img) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpaw-'));
  const inp = path.join(dir, 'in.png'),
    out = path.join(dir, 'out.png');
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
      } catch {
        /* try the next one */
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return null;
}

const CUTOUT_HELP =
  "Couldn't cut your pet out of this photo (the background is too close to its colors).\n\n" +
  'Fix: install the background remover once, then try again:\n    pip install "rembg[cpu]"\n\n' +
  'Or use a photo with a plain background, or a PNG with the background already removed.';

// the flood fill fallback fails quietly on busy or same colored backgrounds: catch the obvious cases
function checkCutout(img) {
  let n = 0,
    x0 = img.w,
    y0 = img.h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      if (img.d[(y * img.w + x) * 4 + 3] < 128) continue;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  const cx = img.w / 2,
    cy = img.h / 2;
  const coversCenter = x0 <= cx && cx <= x1 && y0 <= cy && cy <= y1;
  if (n < img.w * img.h * 0.08 || n > img.w * img.h * 0.92 || !coversCenter) throw new Error(CUTOUT_HELP);
  return img;
}

// Fallback: magic wand from the borders. Works for plain or soft backgrounds.
function floodRemove(img, tol = 26) {
  const { w, h, d } = img;
  const bg = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => {
    const i = y * w + x;
    if (!bg[i]) {
      bg[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  const near = (a, b) => {
    const dr = d[a * 4] - d[b * 4],
      dg = d[a * 4 + 1] - d[b * 4 + 1],
      db = d[a * 4 + 2] - d[b * 4 + 2];
    return dr * dr + dg * dg + db * db < tol * tol;
  };
  while (stack.length) {
    const i = stack.pop(),
      x = i % w,
      y = (i / w) | 0;
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!bg[j] && near(i, j)) {
        bg[j] = 1;
        stack.push(j);
      }
    }
  }
  const out = { w, h, d: new Uint8Array(d) };
  for (let i = 0; i < w * h; i++) if (bg[i]) out.d[i * 4 + 3] = 0;
  return keepLargestBlob(out);
}

function keepLargestBlob(img) {
  const { w, h, d } = img;
  const label = new Int32Array(w * h);
  let best = 0,
    bestSize = 0,
    next = 0;
  for (let s = 0; s < w * h; s++) {
    if (label[s] || d[s * 4 + 3] < 128) continue;
    next++;
    let size = 0;
    const stack = [s];
    label[s] = next;
    while (stack.length) {
      const i = stack.pop(),
        x = i % w,
        y = (i / w) | 0;
      size++;
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!label[j] && d[j * 4 + 3] >= 128) {
          label[j] = next;
          stack.push(j);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = next;
    }
  }
  for (let i = 0; i < w * h; i++) if (label[i] !== best) d[i * 4 + 3] = 0;
  return img;
}

// ---------- pixel art ----------

function crop(img) {
  const b = bbox(img, 128);
  if (!b) throw new Error("Couldn't find the pet in that photo. Try one with a plainer background.");
  return cropTo(img, b);
}

function punch(img) {
  // lift dark pets, saturation + contrast, and hard alpha
  const d = img.d;
  let sum = 0,
    n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] >= 128) {
      sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      n++;
    }
  }
  const mean = n ? sum / n : 128;
  // a black cat averages ~30: brighten so fur shading and eyes survive the outline and palette
  const gamma = mean < 75 ? Math.log(55 / 255) / Math.log(Math.max(mean, 8) / 255) : 1;
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = d[i + 3] >= 128 ? 255 : 0;
    if (gamma !== 1) for (let k = 0; k < 3; k++) d[i + k] = 255 * Math.pow(d[i + k] / 255, gamma);
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    for (let k = 0; k < 3; k++) {
      let v = l + (d[i + k] - l) * (gamma !== 1 ? 0.7 : 1.35); // saturation (dark fur: calm the brown noise)
      v = (v - 128) * (gamma !== 1 ? 1.25 : 1.12) + 128; // contrast
      d[i + k] = Math.max(0, Math.min(255, v));
    }
  }
}

function quantize(img, k) {
  lockPalette(img, medianCut(img, k));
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
  [
    'sit',
    2,
    [
      { sx: 1.08, sy: 0.86 },
      { sx: 1.1, sy: 0.84 },
    ],
  ],
  [
    'sleep',
    1.5,
    [
      { sx: 1.16, sy: 0.7, dark: 1 },
      { sx: 1.18, sy: 0.68, dark: 1 },
    ],
  ],
  [
    'wave',
    6,
    [{ shear: 0.16, st: [['wave', 0.58, 0.1]] }, { shear: 0.06 }, { shear: -0.16, st: [['wave', 0.58, 0.1]] }, { shear: -0.06 }],
  ],
  [
    'smile',
    6,
    [
      { st: [['heart', 0, -7]] },
      { dy: -2, sy: 1.04, st: [['heart', 0, -8]] },
      { dy: -3, st: [['heart', 0, -9]] },
      {
        dy: -1,
        st: [
          ['sparkle', 0.4, -6],
          ['sparkle', -0.4, -4],
        ],
      },
    ],
  ],
  [
    'cry',
    6,
    [0, 1, 2, 1].map((p, i) => ({
      dx: i % 2 ? 1 : -1,
      sy: 0.95,
      st: [
        ['tear', -0.18, 0.4 + p * 0.06],
        ['tear', 0.18, 0.4 + p * 0.06],
      ],
    })),
  ],
  [
    'dragged',
    4,
    [
      { sx: 0.9, sy: 1.12, shear: 0.12 },
      { sx: 0.9, sy: 1.12, shear: -0.12 },
    ],
  ],
  [
    'fall',
    1,
    [
      { sx: 0.92, sy: 1.1 },
      { sx: 1.16, sy: 0.82 },
    ],
  ],
  ['play', 10, [1, 0.5, -0.5, -1, -0.5, 0.5].map((sx, i) => ({ sx, dy: -[0, 3, 5, 5, 3, 0][i] }))],
];

function drawFrame(sheet, cx, cy, spr, f) {
  const sx = f.sx ?? 1,
    sy = f.sy ?? 1,
    shear = f.shear ?? 0;
  const ax = cx + CELL / 2 + (f.dx ?? 0),
    ay = cy + CELL - 1 + (f.dy ?? 0);
  for (let Y = cy; Y < cy + CELL; Y++)
    for (let X = cx; X < cx + CELL; X++) {
      const v = Y + 0.5 - ay; // negative = above ground
      const u = X + 0.5 - ax + shear * v; // lean the top
      const srcX = Math.floor(u / sx + spr.w / 2),
        srcY = Math.floor(spr.h + v / sy);
      if (srcX < 0 || srcY < 0 || srcX >= spr.w || srcY >= spr.h) continue;
      const s = (srcY * spr.w + srcX) * 4;
      if (!spr.d[s + 3]) continue;
      const t = (Y * sheet.w + X) * 4,
        k = f.dark ? 0.72 : 1;
      sheet.d[t] = spr.d[s] * k;
      sheet.d[t + 1] = spr.d[s + 1] * k;
      sheet.d[t + 2] = spr.d[s + 2] * k;
      sheet.d[t + 3] = 255;
    }
  // stamps: position relative to sprite box (x: -0.5..0.5 of width, y: 0 top..1 bottom, or px above if y < 0)
  const top = ay - spr.h * Math.abs(sy),
    wide = spr.w * Math.abs(sx);
  for (const [name, rx, ry] of f.st || []) {
    const st = STAMPS[name];
    const ox = Math.round(ax + rx * wide - st[0].length / 2);
    const oy = Math.round(ry < 0 ? top + ry - st.length / 2 : top + ry * spr.h * Math.abs(sy));
    st.forEach((row, yy) =>
      [...row].forEach((ch, xx) => {
        const c = STAMP_COLORS[ch];
        const X = ox + xx,
          Y = oy + yy;
        if (!c || X < cx || Y < cy || X >= cx + CELL || Y >= cy + CELL) return;
        const t = (Y * sheet.w + X) * 4;
        sheet.d[t] = c[0];
        sheet.d[t + 1] = c[1];
        sheet.d[t + 2] = c[2];
        sheet.d[t + 3] = 255;
      }),
    );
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
  generate,
  buildPet,
  photoToSprite,
  tryRembg,
  CELL,
  PIX,
};
