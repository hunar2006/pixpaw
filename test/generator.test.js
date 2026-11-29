const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { generate, CELL, PIX } = require('../src/generator');
const { decode, opaqueCount } = require('../src/image');
const { readPack } = require('../src/pack');
const { tmpDir, catPhoto } = require('./helpers');

const ANIMS = ['idle', 'walk', 'sit', 'sleep', 'wave', 'smile', 'cry', 'dragged', 'fall', 'play'];

for (const opaque of [false, true]) {
  test(`generator makes a valid pet pack from a ${opaque ? 'plain background' : 'transparent'} photo`, () => {
    const dir = tmpDir();
    const out = path.join(dir, 'pet');
    const manifest = generate(catPhoto(path.join(dir, 'cat.png'), { opaque }), out, 'Tester');

    assert.deepEqual(readPack(out), manifest);
    assert.equal(manifest.name, 'Tester');
    assert.equal(manifest.cell, CELL);
    assert.deepEqual(Object.keys(manifest.animations), ANIMS);

    const sprite = decode(path.join(out, 'sprite.png'));
    assert.ok(sprite.w <= PIX && sprite.h <= PIX, `sprite is ${sprite.w}x${sprite.h}`);
    assert.ok(opaqueCount(sprite) > sprite.w * sprite.h * 0.3, 'sprite is mostly empty');

    const sheet = decode(path.join(out, 'sheet.png'));
    for (const [name, a] of Object.entries(manifest.animations)) {
      for (let f = 0; f < a.frames; f++) {
        let n = 0;
        for (let y = a.row * CELL; y < (a.row + 1) * CELL; y++)
          for (let x = f * CELL; x < (f + 1) * CELL; x++) if (sheet.d[(y * sheet.w + x) * 4 + 3]) n++;
        assert.ok(n > 100, `${name} frame ${f} is empty`);
      }
    }
  });
}

test('generator rejects a file that is not a photo', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'notes.png');
  require('fs').writeFileSync(file, 'hello');
  assert.throws(() => generate(file, path.join(dir, 'pet'), 'x'), /PNG or JPG/);
});
