// Small image helpers shared by the generator, the AI pipeline and the build script.
// An image is { w, h, d } with d an RGBA Uint8Array, row major.
const fs = require('fs');
const { PNG } = require('pngjs');
const jpeg = require('jpeg-js');

const OUTLINE = [30, 22, 30];

const px = (img, x, y) => (y * img.w + x) * 4;
const blank = (w, h) => ({ w, h, d: new Uint8Array(w * h * 4) });

function solid(w, h, rgb) {
  const img = blank(w, h);
  for (let i = 0; i < img.d.length; i += 4) img.d.set([rgb[0], rgb[1], rgb[2], 255], i);
  return img;
}

// ---------- io ----------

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
  const W = o >= 5 ? h : w,
    H = o >= 5 ? w : h;
  const out = blank(W, H);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let nx = x,
        ny = y;
      switch (o) {
        case 2:
          nx = w - 1 - x;
          break;
        case 3:
          nx = w - 1 - x;
          ny = h - 1 - y;
          break;
        case 4:
          ny = h - 1 - y;
          break;
        case 5:
          nx = y;
          ny = x;
          break;
        case 6:
          nx = h - 1 - y;
          ny = x;
          break;
        case 7:
          nx = h - 1 - y;
          ny = w - 1 - x;
          break;
        case 8:
          nx = y;
          ny = w - 1 - x;
          break;
      }
      const s = (y * w + x) * 4,
        t = (ny * W + nx) * 4;
      out.d[t] = d[s];
      out.d[t + 1] = d[s + 1];
      out.d[t + 2] = d[s + 2];
      out.d[t + 3] = d[s + 3];
    }
  return out;
}

// ---------- resize ----------

// area average downscale, alpha weighted
function downscale(img, W, H) {
  const { w, h, d } = img;
  const out = blank(W, H);
  for (let Y = 0; Y < H; Y++) {
    const y0 = Math.floor((Y * h) / H),
      y1 = Math.max(y0 + 1, Math.floor(((Y + 1) * h) / H));
    for (let X = 0; X < W; X++) {
      const x0 = Math.floor((X * w) / W),
        x1 = Math.max(x0 + 1, Math.floor(((X + 1) * w) / W));
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        n = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4,
            al = d[i + 3];
          r += d[i] * al;
          g += d[i + 1] * al;
          b += d[i + 2] * al;
          a += al;
          n++;
        }
      const o = (Y * W + X) * 4;
      if (a > 0) {
        out.d[o] = r / a;
        out.d[o + 1] = g / a;
        out.d[o + 2] = b / a;
      }
      out.d[o + 3] = a / n;
    }
  }
  return out;
}

function fit(img, max) {
  const k = Math.min(1, max / Math.max(img.w, img.h));
  return k < 1 ? downscale(img, Math.max(1, Math.round(img.w * k)), Math.max(1, Math.round(img.h * k))) : img;
}

function nearest(img, W, H) {
  const out = blank(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = px(img, Math.min(img.w - 1, Math.floor((x * img.w) / W)), Math.min(img.h - 1, Math.floor((y * img.h) / H)));
      out.d.set(img.d.subarray(s, s + 4), (y * W + x) * 4);
    }
  return out;
}

// ---------- alpha, crop, paste ----------

function hasTransparency(img) {
  let n = 0;
  for (let i = 3; i < img.d.length; i += 4) if (img.d[i] < 128) n++;
  return n > img.w * img.h * 0.05;
}

function hardAlpha(img) {
  for (let i = 3; i < img.d.length; i += 4) img.d[i] = img.d[i] >= 128 ? 255 : 0;
  return img;
}

const opaqueCount = (img) => {
  let n = 0;
  for (let i = 3; i < img.d.length; i += 4) if (img.d[i]) n++;
  return n;
};

// [x0, y0, x1, y1) of the pixels with alpha >= minAlpha, or null when there are none
function bbox(img, minAlpha = 1) {
  let x0 = img.w,
    y0 = img.h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      if (img.d[px(img, x, y) + 3] >= minAlpha) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

function cropTo(img, [x0, y0, x1, y1]) {
  const out = blank(x1 - x0, y1 - y0);
  for (let y = 0; y < out.h; y++) out.d.set(img.d.subarray(px(img, x0, y + y0), px(img, x1, y + y0)), y * out.w * 4);
  return out;
}

// copies src's opaque pixels (alpha >= 128) onto dst at ox, oy
function paste(dst, src, ox, oy) {
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++) {
      const X = x + ox,
        Y = y + oy;
      if (X < 0 || Y < 0 || X >= dst.w || Y >= dst.h) continue;
      const s = px(src, x, y);
      if (src.d[s + 3] < 128) continue;
      const t = px(dst, X, Y);
      dst.d[t] = src.d[s];
      dst.d[t + 1] = src.d[s + 1];
      dst.d[t + 2] = src.d[s + 2];
      dst.d[t + 3] = 255;
    }
}

function flipH(img) {
  const out = blank(img.w, img.h);
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      out.d.set(img.d.subarray(px(img, x, y), px(img, x, y) + 4), px(out, img.w - 1 - x, y));
    }
  return out;
}

// 1px dark outline around the opaque pixels; the result is 2px wider and taller
function outline(img, color = OUTLINE) {
  const out = blank(img.w + 2, img.h + 2);
  const at = (x, y) => x >= 0 && y >= 0 && x < img.w && y < img.h && img.d[(y * img.w + x) * 4 + 3] > 0;
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      const t = (y * out.w + x) * 4;
      if (at(x - 1, y - 1)) {
        const s = ((y - 1) * img.w + x - 1) * 4;
        for (let k = 0; k < 4; k++) out.d[t + k] = img.d[s + k];
        continue;
      }
      let edge = false;
      for (let dy = -1; dy <= 1 && !edge; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (at(x - 1 + dx, y - 1 + dy)) {
            edge = true;
            break;
          }
      if (edge) {
        out.d[t] = color[0];
        out.d[t + 1] = color[1];
        out.d[t + 2] = color[2];
        out.d[t + 3] = 255;
      }
    }
  return out;
}

// ---------- palette ----------

// median cut palette of the opaque pixels, up to k colors
function medianCut(img, k) {
  const all = [];
  for (let i = 0; i < img.d.length; i += 4) if (img.d[i + 3]) all.push([img.d[i], img.d[i + 1], img.d[i + 2]]);
  const boxes = [all];
  while (boxes.length < k) {
    let bi = -1,
      best = 0,
      ch = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let mn = 255,
          mx = 0;
        for (const p of b) {
          if (p[c] < mn) mn = p[c];
          if (p[c] > mx) mx = p[c];
        }
        if (mx - mn > best) {
          best = mx - mn;
          bi = i;
          ch = c;
        }
      }
    });
    if (bi < 0) break;
    const b = boxes[bi].sort((p, q) => p[ch] - q[ch]);
    boxes.splice(bi, 1, b.slice(0, b.length >> 1), b.slice(b.length >> 1));
  }
  return boxes.filter((b) => b.length).map((b) => [0, 1, 2].map((c) => Math.round(b.reduce((s, p) => s + p[c], 0) / b.length)));
}

// snap every opaque pixel to its nearest palette color; returns the mean color error before snapping
function lockPalette(img, pal) {
  let err = 0,
    n = 0;
  for (let i = 0; i < img.d.length; i += 4) {
    if (!img.d[i + 3]) continue;
    let bd = Infinity,
      bc = pal[0];
    for (const c of pal) {
      const d = (c[0] - img.d[i]) ** 2 + (c[1] - img.d[i + 1]) ** 2 + (c[2] - img.d[i + 2]) ** 2;
      if (d < bd) {
        bd = d;
        bc = c;
      }
    }
    img.d[i] = bc[0];
    img.d[i + 1] = bc[1];
    img.d[i + 2] = bc[2];
    err += Math.sqrt(bd);
    n++;
  }
  return n ? err / n : 0;
}

module.exports = {
  OUTLINE,
  px,
  blank,
  solid,
  decode,
  decodeBuffer,
  encodePng,
  writePng,
  exifOrientation,
  orient,
  downscale,
  fit,
  nearest,
  hasTransparency,
  hardAlpha,
  opaqueCount,
  bbox,
  cropTo,
  paste,
  flipH,
  outline,
  medianCut,
  lockPalette,
};
