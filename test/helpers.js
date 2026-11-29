// Shared test helpers. Photos are drawn in code, so the repo holds no test images.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { blank, solid, writePng } = require('../src/image');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pixpaw-test-'));

// an orange cat shape (body, head, ears, belly, eyes) on a transparent or plain blue background
function catPhoto(file, { opaque = false } = {}) {
  const w = 320,
    h = 260;
  const img = opaque ? solid(w, h, [70, 140, 220]) : blank(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let c = null;
      if (((x - 160) / 90) ** 2 + ((y - 170) / 60) ** 2 < 1 || ((x - 200) / 50) ** 2 + ((y - 100) / 45) ** 2 < 1)
        c = [240, 150, 60];
      if (y > 45 && y < 75 && (Math.abs(x - 175) < (y - 45) / 2 || Math.abs(x - 225) < (y - 45) / 2)) c = [120, 70, 30];
      if (((x - 160) / 50) ** 2 + ((y - 185) / 30) ** 2 < 1) c = [255, 240, 220];
      if ((x - 190) ** 2 + (y - 95) ** 2 < 36 || (x - 215) ** 2 + (y - 95) ** 2 < 36) c = [20, 20, 30];
      if (c) img.d.set([...c, 255], (y * w + x) * 4);
    }
  writePng(img, file);
  return file;
}

// fill a rectangle of img with an opaque color
function rect(img, x0, y0, w, h, rgb) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) img.d.set([...rgb, 255], (y * img.w + x) * 4);
}

module.exports = { tmpDir, catPhoto, rect };
