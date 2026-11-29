// AI pets with no Python: FLUX.2 klein 4B on Cloudflare Workers AI (the user's own free account),
// plus the same cleanup as ai/pixpaw_ai.py, in plain JS.
//
// Flow: photo -> one base pixel art sprite -> one call per animation row (the base sprite is the
// reference, so the pet stays consistent) -> key out, slice, one scale per row, shrink to 64px,
// lock to the base palette, fix facing, anchor -> sheet.png + manifest.json.
//
//   node src/ai.js photo.jpg outDir --species cat [--mock]      (CF_ACCOUNT_ID / CF_API_TOKEN for real runs)
const fs = require('fs');
const path = require('path');
const G = require('./generator');

const PALETTE = 20, DS = 4, INPUT_MAX = 448;

// High spends more of the free daily allowance on each pet: you pick the base from 4, canvases are
// 1.5x bigger, frames are 96px, and every row is drawn twice and the better one kept.
const QUALITY = {
  standard: { cell: 64, targetH: 52, candidates: 2, canvasScale: 1, minAttempts: 1, maxAttempts: 3 },
  high: { cell: 96, targetH: 78, candidates: 4, canvasScale: 1.5, minAttempts: 2, maxAttempts: 3 },
};
const NEURONS_OUT_TILE = 26.05, NEURONS_IN_TILE = 5.37, FREE_NEURONS = 10000;
const MAGENTA = [255, 0, 255];

// name, frames, cols, rows, canvas w, canvas h, anchor, fps, frame descriptions
const ROWS = [
  ['idle', 4, 2, 2, 1024, 1024, 'bottom', 5, '1 standing relaxed; 2 chest slightly raised, breathing in; 3 standing with eyes closed in a blink; 4 chest slightly lowered, breathing out'],
  ['walk', 4, 2, 2, 1024, 1024, 'bottom', 8, '1 front right leg and back left leg forward; 2 legs passing under the body; 3 front left leg and back right leg forward; 4 legs passing under the body, head bobbing slightly'],
  ['sit', 2, 2, 1, 1024, 512, 'bottom', 2, '1 sitting upright on its haunches, tail around its paws; 2 same pose, head tilted slightly'],
  ['sleep', 2, 2, 1, 1024, 512, 'bottom', 1.5, '1 curled up asleep, eyes closed; 2 same pose, body slightly expanded as it breathes, no letters or Z symbols'],
  ['wave', 4, 2, 2, 1024, 1024, 'bottom', 6, '1 sitting, one front paw down; 2 paw raised to shoulder height; 3 paw raised high and tilted outward; 4 paw back at shoulder height'],
  ['smile', 4, 2, 2, 1024, 1024, 'bottom', 6, '1 standing with a big happy smile and happy closed eyes; 2 crouching to hop; 3 small hop in the air; 4 landing, still smiling'],
  ['cry', 4, 2, 2, 1024, 1024, 'bottom', 6, '1 sitting, ears down, teary eyes; 2 tears running down its cheeks; 3 head lowered, sobbing; 4 tears dripping, mouth wobbling'],
  ['dragged', 2, 2, 1, 1024, 512, 'top', 4, '1 hanging by the scruff of its neck, legs dangling, body limp, nothing visible holding it; 2 same pose swung slightly, legs swaying'],
  ['fall', 2, 2, 1, 1024, 512, 'center', 1, '1 falling with all four legs spread and ears up; 2 falling with legs flailing in another position, mouth open in surprise'],
  ['play', 6, 3, 2, 1536, 1024, 'bottom', 10, '1 crouching low, eyeing a small red ball; 2 pouncing forward; 3 batting the ball with a front paw; 4 ball bouncing above its head; 5 catching the ball between its paws; 6 rolling onto its back holding the ball'],
];
const LOOPING = new Set(['idle', 'walk', 'sleep']);
const FOUR_LEGGED = new Set(['cat', 'dog', 'hamster', 'rabbit', 'pet', 'puppy', 'kitten', 'fox', 'guinea pig']);

const detailText = (details) => (details ? ` Details about this pet: ${details}.` : '');
const promptBase = (species, details) =>
  `Redraw the ${species} in image 1 as a brand new cute chibi pixel art desktop pet character.${detailText(details)} `
  + 'Copy only who it is: fur or skin colors, patterns and markings, eye color, ear and face shape, and accessories such as a collar or tag. '
  + 'Do not copy the photo\'s pose, posture, camera angle, crop, lighting or background. '
  + 'New pose: sitting upright, three quarter view facing slightly right, head toward the viewer, big expressive eyes, small happy face, '
  + 'full body with paws and tail visible, centered with a wide margin, filling about 60 percent of the image height. '
  + 'Clean dark outline, flat shading, limited palette. Plain solid magenta (#FF00FF) background, no shadow, no ground, no text.';
const promptRow = (species, details, cols, rows, n, frames) =>
  `Image 1 is the reference pet sprite. Image 2 is a real photo of the same pet: use it only to check exact colors, `
  + `markings and accessories; ignore its pose, angle, lighting and style.${detailText(details)} Draw a sprite sheet of this exact same ${species}: a grid of ${cols} columns by `
  + `${rows} rows of equal square cells, ${n} frames in total, on a plain solid magenta (#FF00FF) background. `
  + 'No borders, no grid lines, no text, no numbers. Each cell holds one full body frame, drawn at the same size '
  + 'and the same position in every cell, filling about 70 percent of the cell height, three quarter view facing right, '
  + `with the same colors, markings, proportions and pixel art style as image 1. Frames in reading order: ${frames}`;

class RowError extends Error {}

// ---------- small image helpers ({w, h, d: RGBA Uint8Array}) ----------

const px = (img, x, y) => (y * img.w + x) * 4;

function solid(w, h, rgb) {
  const img = G.blank(w, h);
  for (let i = 0; i < img.d.length; i += 4) img.d.set([rgb[0], rgb[1], rgb[2], 255], i);
  return img;
}

function paste(dst, src, ox, oy) {
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
    const X = x + ox, Y = y + oy;
    if (X < 0 || Y < 0 || X >= dst.w || Y >= dst.h) continue;
    const s = px(src, x, y);
    if (src.d[s + 3] < 128) continue;
    const t = px(dst, X, Y);
    dst.d[t] = src.d[s]; dst.d[t + 1] = src.d[s + 1]; dst.d[t + 2] = src.d[s + 2]; dst.d[t + 3] = 255;
  }
}

function nearest(img, W, H) {
  const out = G.blank(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = px(img, Math.min(img.w - 1, Math.floor((x * img.w) / W)), Math.min(img.h - 1, Math.floor((y * img.h) / H)));
    out.d.set(img.d.subarray(s, s + 4), (y * W + x) * 4);
  }
  return out;
}

function hardAlpha(img) {
  for (let i = 3; i < img.d.length; i += 4) img.d[i] = img.d[i] >= 128 ? 255 : 0;
  return img;
}

function shrink(img, W, H) { return hardAlpha(G.downscale(img, Math.max(1, W), Math.max(1, H))); }

function flipH(img) {
  const out = G.blank(img.w, img.h);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    out.d.set(img.d.subarray(px(img, x, y), px(img, x, y) + 4), px(out, img.w - 1 - x, y));
  }
  return out;
}

function bbox(img) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.d[px(img, x, y) + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

function cropTo(img, [x0, y0, x1, y1]) {
  const out = G.blank(x1 - x0, y1 - y0);
  for (let y = 0; y < out.h; y++) out.d.set(img.d.subarray(px(img, x0, y + y0), px(img, x1, y + y0)), y * out.w * 4);
  return out;
}

const opaqueCount = (img) => { let n = 0; for (let i = 3; i < img.d.length; i += 4) if (img.d[i]) n++; return n; };

// clear the background: median of the four 16px corners, anything within RGB distance tol goes
function keyOut(img, tol = 60) {
  const ch = [[], [], []];
  for (const [cx, cy] of [[0, 0], [img.w - 16, 0], [0, img.h - 16], [img.w - 16, img.h - 16]]) {
    for (let y = cy; y < cy + 16; y++) for (let x = cx; x < cx + 16; x++) {
      const i = px(img, x, y);
      for (let k = 0; k < 3; k++) ch[k].push(img.d[i + k]);
    }
  }
  const bg = ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
  const out = { w: img.w, h: img.h, d: new Uint8Array(img.d) };
  for (let i = 0; i < out.d.length; i += 4) {
    const dr = out.d[i] - bg[0], dg = out.d[i + 1] - bg[1], db = out.d[i + 2] - bg[2];
    out.d[i + 3] = dr * dr + dg * dg + db * db > tol * tol ? 255 : 0;
  }
  return out;
}

// connected regions of the alpha mask at 1/DS scale
function regions(img) {
  const w = Math.ceil(img.w / DS), h = Math.ceil(img.h / DS);
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = img.d[px(img, x * DS, y * DS) + 3] ? 1 : 0;
  const lab = new Int32Array(w * h);
  const stats = [null];
  const stack = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s]) continue;
    const id = stats.length;
    const st = { id, size: 0, sx: 0, sy: 0, x0: w, y0: h, x1: 0, y1: 0 };
    let top = 0;
    stack[top++] = s; lab[s] = id;
    while (top) {
      const i = stack[--top], x = i % w, y = (i / w) | 0;
      st.size++; st.sx += x; st.sy += y;
      if (x < st.x0) st.x0 = x; if (y < st.y0) st.y0 = y; if (x + 1 > st.x1) st.x1 = x + 1; if (y + 1 > st.y1) st.y1 = y + 1;
      if (x + 1 < w && mask[i + 1] && !lab[i + 1]) { lab[i + 1] = id; stack[top++] = i + 1; }
      if (x > 0 && mask[i - 1] && !lab[i - 1]) { lab[i - 1] = id; stack[top++] = i - 1; }
      if (y + 1 < h && mask[i + w] && !lab[i + w]) { lab[i + w] = id; stack[top++] = i + w; }
      if (y > 0 && mask[i - w] && !lab[i - w]) { lab[i - w] = id; stack[top++] = i - w; }
    }
    stats.push(st);
  }
  return { lab, w, h, stats: stats.slice(1) };
}

// keep only pixels whose region is in ids, cropped tight
function extract(img, reg, ids, box) {
  const keep = new Set(ids);
  const [bx0, by0, bx1, by1] = box || [0, 0, img.w, img.h];
  const out = G.blank(bx1 - bx0, by1 - by0);
  for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
    const s = px(img, x, y);
    if (!img.d[s + 3] || !keep.has(reg.lab[((y / DS) | 0) * reg.w + ((x / DS) | 0)])) continue;
    out.d.set(img.d.subarray(s, s + 4), ((y - by0) * out.w + (x - bx0)) * 4);
  }
  const b = bbox(out);
  if (!b) throw new RowError('empty frame');
  return cropTo(out, b);
}

function medianCut(img, k) {
  const all = [];
  for (let i = 0; i < img.d.length; i += 4) if (img.d[i + 3]) all.push([img.d[i], img.d[i + 1], img.d[i + 2]]);
  const boxes = [all];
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
  return boxes.filter((b) => b.length).map((b) => [0, 1, 2].map((c) => Math.round(b.reduce((s, p) => s + p[c], 0) / b.length)));
}

// snap to the base palette; returns mean color error before snapping
function lockPalette(img, pal) {
  let err = 0, n = 0;
  for (let i = 0; i < img.d.length; i += 4) {
    if (!img.d[i + 3]) continue;
    let bd = Infinity, bc = pal[0];
    for (const c of pal) {
      const d = (c[0] - img.d[i]) ** 2 + (c[1] - img.d[i + 1]) ** 2 + (c[2] - img.d[i + 2]) ** 2;
      if (d < bd) { bd = d; bc = c; }
    }
    img.d[i] = bc[0]; img.d[i + 1] = bc[1]; img.d[i + 2] = bc[2];
    err += Math.sqrt(bd); n++;
  }
  return n ? err / n : 0;
}

function silhouette(img, size = 32) {
  const b = bbox(img);
  const m = new Uint8Array(size * size);
  if (!b) return m;
  const c = cropTo(img, b);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    m[y * size + x] = c.d[px(c, Math.floor((x * c.w) / size), Math.floor((y * c.h) / size)) + 3] ? 1 : 0;
  }
  return m;
}

function iou(a, b) {
  let i = 0, u = 0;
  for (let k = 0; k < a.length; k++) { if (a[k] && b[k]) i++; if (a[k] || b[k]) u++; }
  return u ? i / u : 1;
}

const alphaMask = (img) => { const m = new Uint8Array(img.w * img.h); for (let i = 0; i < m.length; i++) m[i] = img.d[i * 4 + 3] ? 1 : 0; return m; };

function place(frame, anchor, C) {
  const cell = G.blank(C, C);
  let sx = 0, n = 0, minY = frame.h, maxY = 0, minX = frame.w, maxX = 0;
  for (let y = 0; y < frame.h; y++) for (let x = 0; x < frame.w; x++) {
    if (!frame.d[px(frame, x, y) + 3]) continue;
    sx += x; n++;
    if (y < minY) minY = y; if (y > maxY) maxY = y; if (x < minX) minX = x; if (x > maxX) maxX = x;
  }
  let ox, oy;
  const mid = C / 2, pad = Math.round(C / 32);
  if (anchor === 'bottom') { ox = Math.round(mid - sx / n); oy = C - pad - maxY; }
  else if (anchor === 'top') { ox = Math.round(mid - sx / n); oy = pad - minY; }
  else { ox = Math.round(mid - (minX + maxX + 1) / 2); oy = Math.round(mid - (minY + maxY + 1) / 2); }
  paste(cell, frame, ox, oy);
  return cell;
}

// ---------- pipeline ----------

function preparePhoto(file) {
  let img = G.fit(G.decode(file), 1024);
  if (!G.hasTransparency(img)) img = G.tryRembg(img) || img;   // optional, local: rembg if installed
  if (G.hasTransparency(img)) {
    const b = bbox(hardAlpha(img));
    if (b) img = cropTo(img, b);
    const side = Math.round(Math.max(img.w, img.h) * 1.25);
    const sq = solid(side, side, MAGENTA);
    paste(sq, img, (side - img.w) >> 1, (side - img.h) >> 1);
    img = sq;
  }
  return G.fit(img, INPUT_MAX);  // Cloudflare: inputs under 512x512
}

function makeBase(img, cfg) {
  let rgba = keyOut(img);
  const reg = regions(rgba);
  if (!reg.stats.length) throw new Error("The AI didn't draw a pet. Try again, or try another photo.");
  const biggest = reg.stats.reduce((a, b) => (b.size > a.size ? b : a));
  rgba = extract(rgba, reg, [biggest.id]);
  const small = shrink(rgba, Math.round(rgba.w * (cfg.targetH / rgba.h)), cfg.targetH);
  const side = Math.round(Math.max(rgba.w, rgba.h) * 1.4);
  const ref = solid(side, side, MAGENTA);
  paste(ref, rgba, (side - rgba.w) >> 1, (side - rgba.h) >> 1);
  return {
    h: rgba.h, area: opaqueCount(rgba), small,
    palette: medianCut(small, PALETTE),
    sil: silhouette(small), silFlip: silhouette(flipH(small)),
    ref: G.fit(ref, INPUT_MAX),
  };
}

function sliceRow(img, row) {
  const [name, n, cols, rows] = row;
  const rgba = keyOut(img);
  const cw = rgba.w / cols, ch = rgba.h / rows;
  const reg = regions(rgba);
  const minSize = (0.005 * cw * ch) / (DS * DS);
  const cells = Array.from({ length: n }, () => []);
  for (const st of reg.stats) {
    if (st.size < minSize) continue;
    const cx = (st.sx / st.size) * DS, cy = (st.sy / st.size) * DS;
    const i = Math.floor(cy / ch) * cols + Math.floor(cx / cw);
    if (i < n) cells[i].push(st);
  }
  return cells.map((parts, i) => {
    parts.sort((a, b) => b.size - a.size);
    if (!parts.length) throw new RowError(`${name}: frame ${i + 1} is empty`);
    if (parts.length > 1 && parts[1].size > 0.5 * parts[0].size) throw new RowError(`${name}: frame ${i + 1} has two pets`);
    const p = parts[0], near = Math.max(p.x1 - p.x0, p.y1 - p.y0) * 0.3;
    const keep = parts.filter((q) => q === p || (q.x0 < p.x1 + near && q.x1 > p.x0 - near && q.y0 < p.y1 + near && q.y1 > p.y0 - near));
    const box = [
      Math.min(...keep.map((q) => q.x0)) * DS, Math.min(...keep.map((q) => q.y0)) * DS,
      Math.min(rgba.w, Math.max(...keep.map((q) => q.x1)) * DS), Math.min(rgba.h, Math.max(...keep.map((q) => q.y1)) * DS),
    ];
    return extract(rgba, reg, keep.map((q) => q.id), box);
  });
}

function cleanRow(frames, row, base, cfg) {
  const [name, , , , , , anchor] = row;
  const C = cfg.cell, maxSize = C - 2 * Math.round(C / 32);
  const areas = frames.map(opaqueCount).sort((a, b) => a - b);
  let k = (cfg.targetH / base.h) * Math.sqrt(base.area / areas[areas.length >> 1]);
  k = Math.min(k, ...frames.map((f) => maxSize / Math.max(f.w, f.h)));
  const problems = [], errs = [], likeness = [];
  const cells = frames.map((f) => {
    let small = shrink(f, Math.round(f.w * k), Math.round(f.h * k));
    if (!opaqueCount(small)) { problems.push('frame vanished when shrunk'); return G.blank(C, C); }
    errs.push(lockPalette(small, base.palette));
    const s = silhouette(small);
    const same = iou(s, base.sil), mirrored = iou(s, base.silFlip);
    if (mirrored > same + 0.1) small = flipH(small);
    likeness.push(Math.max(same, mirrored));
    return place(small, anchor, C);
  });
  if (LOOPING.has(name)) {
    for (let i = 0; i < cells.length; i++) {
      if (iou(alphaMask(cells[i]), alphaMask(cells[(i + 1) % cells.length])) < 0.6) { problems.push('frames jump in a looping animation'); break; }
    }
  }
  const err = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 999;
  if (err > 40) problems.push(`colors drift from the base (error ${Math.round(err)})`);
  const like = likeness.length ? likeness.reduce((a, b) => a + b, 0) / likeness.length : 0;
  // lower is better: problems dominate, then color drift, then how far the shape strays from the base
  return { cells, err, problems, score: problems.length * 1000 + err + (1 - like) * 40 };
}

function canvasFor(row, cfg) {
  let [, , , , w, h] = row;
  const k = Math.min(cfg.canvasScale, 1920 / w, 1920 / h);  // Cloudflare max side is 1920
  return [Math.round((w * k) / 16) * 16, Math.round((h * k) / 16) * 16];
}

const outTiles = (w, h) => Math.ceil(w / 512) * Math.ceil(h / 512);

// rough neuron cost of one pet, typical case (about half the extra retries happen)
function estimate(quality = 'high') {
  const cfg = QUALITY[quality];
  let n = cfg.candidates * (outTiles(1024, 1024) * NEURONS_OUT_TILE + NEURONS_IN_TILE);
  for (const row of ROWS) {
    const [w, h] = canvasFor(row, cfg);
    const attempts = cfg.minAttempts + (cfg.maxAttempts - cfg.minAttempts) * 0.25;
    n += attempts * (outTiles(w, h) * NEURONS_OUT_TILE + 2 * NEURONS_IN_TILE);
  }
  return { neurons: Math.round(n), perDay: Math.max(1, Math.floor(FREE_NEURONS / n)) };
}

function legWording(text, species) {
  if (FOUR_LEGGED.has(species)) return text;
  return text.replace('front right leg and back left leg', 'right leg').replace('front left leg and back right leg', 'left leg')
    .replace('all four legs', 'arms and legs').replace('by the scruff of its neck', 'by the back of its collar')
    .replace(/front paw/g, 'hand').replace(/paw/g, 'hand');
}

// ---------- model calls ----------

function findBase64(o) {
  if (typeof o === 'string' && o.length > 500) return o;
  if (o && typeof o === 'object') for (const v of Object.values(o)) { const f = findBase64(v); if (f) return f; }
  return null;
}

function cloudflare(creds) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(creds.accountId)}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`;
  return async (prompt, refs, w, h, seed) => {
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('width', String(w));
    form.append('height', String(h));
    form.append('seed', String(seed));
    refs.forEach((r, i) => form.append(`input_image_${i}`, new Blob([G.encodePng(r)], { type: 'image/png' }), `ref${i}.png`));
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${creds.token}` }, body: form });
    } catch (e) {
      throw new Error(`Couldn't reach Cloudflare (${e.message}). Check your internet connection.`);
    }
    if ((res.headers.get('content-type') || '').startsWith('image/')) return G.decodeBuffer(Buffer.from(await res.arrayBuffer()));
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { throw new Error(`Cloudflare returned HTTP ${res.status}: ${text.slice(0, 200)}`); }
    if (!res.ok || body.success === false) {
      const msg = (body.errors || []).map((e) => e.message).join('; ') || text.slice(0, 200);
      if (res.status === 401 || res.status === 403) throw new Error(`Cloudflare rejected your key (${msg}). Right click the pet, choose "Set up AI…", and check the Account ID and token.`);
      if (res.status === 429 || /quota|neuron|allocation|limit/i.test(msg)) throw new Error(`Cloudflare's free allowance is used up for today (${msg}). It resets at 00:00 UTC.`);
      throw new Error(`Cloudflare error ${res.status}: ${msg}`);
    }
    const b64 = (body.result && body.result.image) || body.image || findBase64(body);
    if (!b64) throw new Error(`Couldn't find an image in Cloudflare's reply: ${text.slice(0, 200)}`);
    return G.decodeBuffer(Buffer.from(b64.replace(/^data:[^,]+,/, ''), 'base64'));
  };
}

// no model: copies the reference into each cell with jitter. Exercises the whole pipeline for tests.
function mock() {
  return async (prompt, refs, w, h, seed, meta) => {
    let r = seed;
    const rnd = (a, b) => { r = (r * 1103515245 + 12345) % 2147483648; return a + (r / 2147483648) * (b - a); };
    const canvas = solid(w, h, [248, 6, 250]);
    const keyed = keyOut(refs[0]);
    const spr = cropTo(keyed, bbox(keyed));
    if (!meta) {
      const k = (0.6 * h) / spr.h;
      const s = nearest(spr, Math.round(spr.w * k), Math.round(spr.h * k));
      paste(canvas, s, (w - s.w) >> 1, (h - s.h) >> 1);
      return canvas;
    }
    const cw = w / meta.cols, chh = h / meta.rows;
    for (let i = 0; i < meta.n; i++) {
      const k = (0.7 * chh) / spr.h;
      const s = nearest(spr, Math.round(spr.w * k * rnd(0.92, 1.08)), Math.round(spr.h * k * rnd(0.9, 1.06)));
      paste(canvas, s, Math.round((i % meta.cols) * cw + (cw - s.w) / 2 + rnd(-8, 8)), Math.round(Math.floor(i / meta.cols) * chh + chh - s.h - 40));
    }
    return canvas;
  };
}

// ---------- main entry ----------

async function generateAi({
  photo, outDir, name, species = 'pet', details = '', quality = 'high', creds, useMock = false,
  onProgress = () => {}, pickBase = null,
}) {
  const cfg = QUALITY[quality] || QUALITY.high;
  const call = useMock ? mock() : cloudflare(creds);
  species = species.toLowerCase();
  details = String(details || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  let seed = Math.floor(Math.random() * 2 ** 31);
  const total = 1 + ROWS.length;
  let done = 0;

  // 1. base sprite: draw candidates, let the user pick (or take the first)
  const photoImg = preparePhoto(photo);
  let base, baseImg;
  for (let round = 0; ; round++) {
    const cands = [];
    for (let c = 0; c < cfg.candidates; c++) {
      onProgress(done, total, `drawing ideas (${c + 1}/${cfg.candidates})`);
      cands.push(await call(promptBase(species, details), [photoImg], 1024, 1024, seed + c + round * 100));
    }
    const usable = cands.map((img) => { try { return { img, base: makeBase(img, cfg) }; } catch { return null; } }).filter(Boolean);
    if (!usable.length) throw new Error("The AI didn't draw a usable pet. Try again, or try a clearer photo.");
    const choice = pickBase ? await pickBase(usable.map((u) => u.base.small), round) : 0;
    if (choice >= 0 && choice < usable.length) { ({ img: baseImg, base } = usable[choice]); break; }
    if (round >= 1) { ({ img: baseImg, base } = usable[0]); break; }  // one reroll max
  }
  done++;

  // 2. one row per call, base sprite + photo as references; keep the best attempt
  const C = cfg.cell;
  const sheet = G.blank(6 * C, ROWS.length * C);
  const animations = {};
  for (let r = 0; r < ROWS.length; r++) {
    const row = ROWS[r];
    const [rname, n, cols, rows, , , , fps, frames] = row;
    const [w, h] = canvasFor(row, cfg);
    onProgress(done, total, rname);
    const prompt = promptRow(species, details, cols, rows, n, legWording(frames, species));
    let best = null;
    for (let attempt = 0; attempt < cfg.maxAttempts; attempt++) {
      if (best && attempt >= cfg.minAttempts && !best.problems.length) break;
      let result;
      try {
        const img = await call(prompt, [base.ref, photoImg], w, h, seed + 1000 * (r + 1) + attempt, { name: rname, n, cols, rows });
        result = cleanRow(sliceRow(img, row), row, base, cfg);
      } catch (e) {
        if (e instanceof RowError) continue;   // bad grid: redraw
        throw e;                               // network, key, quota: stop
      }
      if (!best || result.score < best.score) best = result;
    }
    if (!best) throw new Error(`The AI couldn't draw a usable "${rname}" animation. Try again (each try is different).`);
    best.cells.forEach((cell, i) => paste(sheet, cell, i * C, r * C));
    animations[rname] = { row: r, frames: n, fps };
    done++;
  }

  fs.mkdirSync(outDir, { recursive: true });
  G.writePng(sheet, path.join(outDir, 'sheet.png'));
  G.writePng(base.small, path.join(outDir, 'sprite.png'));
  G.writePng(baseImg, path.join(outDir, 'base.png'));
  const manifest = {
    format: 'pixpaw-pet/1', name, cell: C, facing: 'right',
    generator: `flux.2-klein-4b ${useMock ? 'mock' : 'cloudflare'} ${quality}`, seed, animations,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  onProgress(total, total, 'done');
  return manifest;
}

module.exports = { generateAi, estimate, ROWS, QUALITY };

if (require.main === module) {
  const args = process.argv.slice(2);
  const flag = (f) => { const i = args.indexOf(f); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const useMock = args.includes('--mock') && args.splice(args.indexOf('--mock'), 1);
  const species = flag('--species') || 'pet';
  const quality = flag('--quality') || 'high';
  const details = flag('--details') || '';
  const [photo, outDir] = args;
  if (!photo || !outDir) { console.log('usage: node src/ai.js photo.jpg outDir [--species cat] [--mock]'); process.exit(1); }
  const creds = { accountId: process.env.CF_ACCOUNT_ID, token: process.env.CF_API_TOKEN };
  if (!useMock && (!creds.accountId || !creds.token)) { console.log('set CF_ACCOUNT_ID and CF_API_TOKEN, or pass --mock'); process.exit(1); }
  generateAi({ photo, outDir, name: path.basename(outDir), species, quality, details, creds, useMock: !!useMock, onProgress: (d, t, l) => console.log(`PROGRESS ${d}/${t} ${l}`) })
    .then(() => console.log('pet pack written to', outDir))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
