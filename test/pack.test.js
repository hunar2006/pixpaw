const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { readPack, checkManifest, pngSize } = require('../src/pack');
const { tmpDir } = require('./helpers');

const KITTEN = path.join(__dirname, '..', 'assets', 'pets', 'kitten');
const kitten = () => JSON.parse(fs.readFileSync(path.join(KITTEN, 'manifest.json'), 'utf8'));
const SHEET = { w: 6 * 64, h: 10 * 64 };

test('the bundled kitten is a valid pack', () => {
  assert.equal(readPack(KITTEN).name, 'Kitten');
  assert.deepEqual(pngSize(path.join(KITTEN, 'sheet.png')), { w: 384, h: 640 });
});

const broken = {
  'no idle animation': [(m) => delete m.animations.idle, /idle/],
  'no animations': [(m) => delete m.animations, /animations/],
  'cell of 0': [(m) => (m.cell = 0), /cell/],
  'cell as text': [(m) => (m.cell = '64'), /cell/],
  'frames of 0': [(m) => (m.animations.walk.frames = 0), /walk/],
  'negative row': [(m) => (m.animations.walk.row = -1), /walk/],
  'no fps': [(m) => delete m.animations.sit.fps, /sit/],
  'row past the sheet': [(m) => (m.animations.play.row = 10), /play.*doesn't fit/],
  'too many frames for the sheet': [(m) => (m.animations.idle.frames = 7), /idle.*doesn't fit/],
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
