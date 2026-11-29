// Builds the bundled starter kitten from hand drawn pixel art.
const path = require('path');
const { buildPet } = require('../src/generator');
const { blank, outline, nearest } = require('../src/image');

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
  g: [240, 150, 60],
  d: [200, 105, 40],
  l: [255, 230, 190],
  p: [255, 160, 170],
  k: [35, 25, 35],
  w: [255, 255, 255],
};

const w = Math.max(...ART.map((r) => r.length)),
  h = ART.length;
const inner = blank(w, h);
ART.forEach((row, y) =>
  [...row].forEach((ch, x) => {
    const c = COLORS[ch];
    if (!c) return;
    const i = (y * w + x) * 4;
    inner.d.set([...c, 255], i);
  }),
);

// same 1px outline as generated pets, then 2x so it's the same on screen size
const big = nearest(outline(inner), (w + 2) * 2, (h + 2) * 2);

buildPet(big, path.join(__dirname, '..', 'assets', 'pets', 'kitten'), 'Kitten');
console.log('built assets/pets/kitten');
