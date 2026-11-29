const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { generateAi, estimate, keyOut, sliceRow, RowError, ROWS, QUALITY } = require('../src/ai');
const { solid, decode, lockPalette, medianCut } = require('../src/image');
const { readPack } = require('../src/pack');
const { tmpDir, catPhoto, rect } = require('./helpers');

const MAGENTA = [255, 0, 255];

test('AI pipeline end to end with the mock backend (standard)', async () => {
  const dir = tmpDir();
  const out = path.join(dir, 'pet');
  const progress = [];
  const manifest = await generateAi({
    photo: catPhoto(path.join(dir, 'cat.png')),
    outDir: out,
    name: 'Mock',
    species: 'cat',
    quality: 'standard',
    useMock: true,
    onProgress: (done, total, label) => progress.push([done, total, label]),
  });

  assert.deepEqual(readPack(out), manifest);
  assert.equal(manifest.cell, QUALITY.standard.cell);
  assert.match(manifest.generator, /mock standard/);
  assert.deepEqual(
    Object.keys(manifest.animations),
    ROWS.map((r) => r.name),
  );
  for (const [i, r] of ROWS.entries()) assert.deepEqual(manifest.animations[r.name], { row: i, frames: r.frames, fps: r.fps });

  const sheet = decode(path.join(out, 'sheet.png'));
  assert.equal(sheet.w, 6 * manifest.cell);
  assert.equal(sheet.h, ROWS.length * manifest.cell);
  assert.deepEqual(progress.at(-1), [ROWS.length + 1, ROWS.length + 1, 'done']);
});

test('AI pipeline (high) asks to pick a base drawing and makes 96px frames', async () => {
  const dir = tmpDir();
  const out = path.join(dir, 'pet');
  const picks = [];
  const manifest = await generateAi({
    photo: catPhoto(path.join(dir, 'cat.png')),
    outDir: out,
    name: 'Mock',
    species: 'dog',
    details: 'brown spots',
    quality: 'high',
    useMock: true,
    pickBase: async (images, round) => {
      picks.push({ n: images.length, round });
      return 1;
    },
  });
  assert.deepEqual(picks, [{ n: QUALITY.high.candidates, round: 0 }]);
  assert.equal(manifest.cell, 96);
  assert.deepEqual(readPack(out), manifest);
});

test('estimate: high costs more than standard and fits the free allowance', () => {
  const s = estimate('standard'),
    h = estimate('high');
  assert.ok(s.neurons < h.neurons);
  assert.ok(h.neurons < 10000);
});

test('keyOut clears the corner color and keeps the rest', () => {
  const img = solid(64, 64, [248, 6, 250]);
  rect(img, 20, 20, 24, 24, [240, 150, 60]);
  const out = keyOut(img);
  const alpha = (x, y) => out.d[(y * 64 + x) * 4 + 3];
  assert.equal(alpha(2, 2), 0);
  assert.equal(alpha(60, 60), 0);
  assert.equal(alpha(30, 30), 255);
  assert.equal(img.d[3], 255, 'input is left alone');
});

// a grid like the model draws for one row: a pet shape in every cell except `skip`
function grid(row, skip = -1) {
  const cw = 160,
    ch = 160;
  const img = solid(row.cols * cw, row.rows * ch, MAGENTA);
  for (let i = 0; i < row.frames; i++) {
    if (i === skip) continue;
    rect(img, (i % row.cols) * cw + 48, Math.floor(i / row.cols) * ch + 40, 60, 80, [240, 150, 60]); // on the slicer's 4px grid
  }
  return img;
}

test('sliceRow cuts one frame per cell', () => {
  const row = ROWS.find((r) => r.name === 'walk');
  const frames = sliceRow(grid(row), row);
  assert.equal(frames.length, row.frames);
  for (const f of frames) assert.deepEqual([f.w, f.h], [60, 80]);
});

test('sliceRow rejects a grid with an empty cell', () => {
  const row = ROWS.find((r) => r.name === 'walk');
  assert.throws(
    () => sliceRow(grid(row, 2), row),
    (e) => e instanceof RowError && /frame 3 is empty/.test(e.message),
  );
});

test('lockPalette snaps every opaque pixel to the palette and reports the error', () => {
  const img = solid(4, 1, [0, 0, 0]);
  img.d.set([250, 10, 10, 255, 10, 240, 10, 255, 20, 20, 20, 0, 128, 128, 128, 255]);
  const pal = [
    [255, 0, 0],
    [0, 255, 0],
    [128, 128, 128],
  ];
  const err = lockPalette(img, pal);
  assert.deepEqual([...img.d.slice(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...img.d.slice(4, 8)], [0, 255, 0, 255]);
  assert.deepEqual([...img.d.slice(8, 12)], [20, 20, 20, 0], 'transparent pixels are left alone');
  assert.deepEqual([...img.d.slice(12, 16)], [128, 128, 128, 255]);
  const expected = (Math.hypot(5, 10, 10) + Math.hypot(10, 15, 10) + 0) / 3;
  assert.ok(Math.abs(err - expected) < 1e-9);
});

test('medianCut gives at most k colors, all from the image', () => {
  const img = solid(8, 8, [10, 20, 30]);
  rect(img, 0, 0, 4, 8, [200, 100, 50]);
  const pal = medianCut(img, 20);
  assert.deepEqual(
    pal.sort(),
    [
      [10, 20, 30],
      [200, 100, 50],
    ].sort(),
  );
});
