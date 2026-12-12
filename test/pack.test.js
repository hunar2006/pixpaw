const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { readPack, checkManifest, pngSize } = require('../src/pack');
const { tmpDir } = require('./helpers');

const KITTEN = path.join(__dirname, '..', 'assets', 'pets', 'kitten');
const kitten = () => JSON.parse(fs.readFileSync(path.join(KITTEN, 'manifest.json'), 'utf8'));
const SHEET = { w: 8 * 64, h: 11 * 64 };

test('the bundled kitten is a valid pack', () => {
  assert.equal(readPack(KITTEN).name, 'Kitten');
  assert.deepEqual(pngSize(path.join(KITTEN, 'sheet.png')), { w: 512, h: 704 });
});

test('the drawn pets have one hat position inside each animation frame', () => {
  const dir = path.dirname(KITTEN);
  for (const id of fs.readdirSync(dir)) {
    if (id === 'kitten' || !fs.statSync(path.join(dir, id)).isDirectory()) continue;
    const { cell, hat, animations } = readPack(path.join(dir, id));
    assert.ok(Number.isInteger(hat.s) && hat.s >= 1 && hat.s <= Math.ceil(cell / 32), id);
    for (const [anim, { frames }] of Object.entries(animations)) {
      const points = hat.frames[anim];
      assert.equal(points.length, frames, id + ' ' + anim);
      for (const point of points)
        assert.ok(point.length === 2 && point.every((n) => Number.isInteger(n) && n >= 0 && n < cell), id + ' ' + anim);
    }
    if (id === 'clover') {
      assert.deepEqual(hat.frames.smile[2], [41, 20]);
      assert.deepEqual(hat.frames.cry[4], [42, 22]);
    }
    if (id === 'mango')
      assert.deepEqual(
        hat.frames.sleep.map(([x]) => x),
        [44, 44, 44, 44],
      );
  }
});

const broken = {
  'no idle animation': [(m) => delete m.animations.idle, /idle/],
  'no animations': [(m) => delete m.animations, /animations/],
  'cell of 0': [(m) => (m.cell = 0), /cell/],
  'cell as text': [(m) => (m.cell = '64'), /cell/],
  'frames of 0': [(m) => (m.animations.walk.frames = 0), /walk/],
  'negative row': [(m) => (m.animations.walk.row = -1), /walk/],
  'no fps': [(m) => delete m.animations.sit.fps, /sit/],
  'row past the sheet': [(m) => (m.animations.play.row = 11), /play.*doesn't fit/],
  'too many frames for the sheet': [(m) => (m.animations.idle.frames = 9), /idle.*doesn't fit/],
  'bad facing': [(m) => (m.facing = 'up'), /facing/],
  'name as a number': [(m) => (m.name = 5), /name/],
};
for (const [what, [breakIt, error]] of Object.entries(broken)) {
  test(`manifest check rejects: ${what}`, () => {
    const m = kitten();
    breakIt(m);
    assert.throws(() => checkManifest(m, SHEET), error);
  });
}

test('manifest check accepts a pack with only idle, facing left', () => {
  checkManifest({ cell: 32, facing: 'left', animations: { idle: { row: 0, frames: 2, fps: 4 } } }, { w: 64, h: 32 });
});

test('readPack explains a missing manifest, bad JSON and a sheet that is not a PNG', () => {
  const dir = tmpDir();
  assert.throws(() => readPack(dir), /manifest\.json/);
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{ nope');
  assert.throws(() => readPack(dir), /manifest\.json/);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(kitten()));
  assert.throws(() => readPack(dir), /sheet\.png/);
  fs.writeFileSync(path.join(dir, 'sheet.png'), 'not a png, just some text in a file');
  assert.throws(() => readPack(dir), /sheet\.png/);
  fs.copyFileSync(path.join(KITTEN, 'sheet.png'), path.join(dir, 'sheet.png'));
  assert.equal(readPack(dir).name, 'Kitten');
});
