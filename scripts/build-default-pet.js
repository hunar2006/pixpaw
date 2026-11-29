// Builds the bundled starter kitten from hand drawn pixel art.
const path = require('path');
const { buildPet } = require('../src/generator');

const ART = [
  '..g.........g.......',
  '..gg.......gg.......',
  '..gpg.....gpg.......',
  '..gppgdgdgppg.......',
  '.ggggddgddgggg......',
  '.gggggggggggggg.....',
  '.ggkwggggggkwgg.....',
  '.ggkkggggggkkgg.....',
  '.gllggggpggggllg....',
  '..glllgwgwglllg.....',
  '...gggllllllgg...gg.',
  '..ggggllllgggg..ggg.',
  '.gggglllllgggggggg..',
  '.ggggllllllggggg....',
  '.ggdgllllllggdgg....',
  '.ggdgllllllggdgg....',
  '..wwg.ww.ww..gww....',
];
const COLORS = {
  g: [240, 150, 60], d: [200, 105, 40], l: [255, 230, 190], p: [255, 160, 170],
  k: [35, 25, 35], w: [255, 255, 255],
};

const w = Math.max(...ART.map((r) => r.length)), h = ART.length;
const inner = { w, h, d: new Uint8Array(w * h * 4) };
ART.forEach((row, y) => [...row].forEach((ch, x) => {
  const c = COLORS[ch];
  if (!c) return;
  const i = (y * w + x) * 4;
  inner.d.set([...c, 255], i);
}));

// add the same 1px outline the generator uses
const out = { w: w + 2, h: h + 2, d: new Uint8Array((w + 2) * (h + 2) * 4) };
const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && inner.d[(y * w + x) * 4 + 3];
for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
  const t = (y * out.w + x) * 4;
  if (at(x - 1, y - 1)) { out.d.set(inner.d.subarray(((y - 1) * w + x - 1) * 4, ((y - 1) * w + x) * 4), t); continue; }
  let edge = false;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x - 1 + dx, y - 1 + dy)) edge = true;
  if (edge) out.d.set([30, 22, 30, 255], t);
}

// scale 2x so it's the same on screen size as generated pets
const big = { w: out.w * 2, h: out.h * 2, d: new Uint8Array(out.w * 2 * out.h * 2 * 4) };
for (let y = 0; y < big.h; y++) for (let x = 0; x < big.w; x++) {
  big.d.set(out.d.subarray(((y >> 1) * out.w + (x >> 1)) * 4, ((y >> 1) * out.w + (x >> 1)) * 4 + 4), (y * big.w + x) * 4);
}

buildPet(big, path.join(__dirname, '..', 'assets', 'pets', 'kitten'), 'Kitten');
console.log('built assets/pets/kitten');
