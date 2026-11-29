// Checks a pet pack (a folder with manifest.json and sheet.png) before the app shows it.
// No electron here, so tests can load it.
const fs = require('fs');
const path = require('path');

// width and height from the PNG header, without decoding the image; null if it isn't a PNG
function pngSize(file) {
  const b = Buffer.alloc(24);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, b, 0, 24, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (b.readUInt32BE(0) !== 0x89504e47 || b.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

// throws an Error saying what's wrong; the pet window can't draw a pack that fails this
function checkManifest(m, sheet) {
  const bad = (why) => {
    throw new Error(why);
  };
  if (!m || typeof m !== 'object' || Array.isArray(m)) bad('manifest.json must hold an object.');
  if (m.name !== undefined && typeof m.name !== 'string') bad('"name" must be text.');
  if (!Number.isInteger(m.cell) || m.cell < 1) bad('"cell" must be the frame size in pixels, a whole number.');
  if (m.facing !== undefined && m.facing !== 'left' && m.facing !== 'right') bad('"facing" must be "left" or "right".');
  if (!m.animations || typeof m.animations !== 'object') bad('"animations" is missing.');
  if (!m.animations.idle) bad('The "idle" animation is missing. Every pet needs one.');
  for (const [name, a] of Object.entries(m.animations)) {
    const ok =
      a &&
      Number.isInteger(a.row) &&
      a.row >= 0 &&
      Number.isInteger(a.frames) &&
      a.frames >= 1 &&
      Number.isFinite(a.fps) &&
      a.fps > 0;
    if (!ok) bad(`Animation "${name}" needs a "row" (0 or more), "frames" (1 or more) and "fps" (above 0).`);
    if ((a.row + 1) * m.cell > sheet.h || a.frames * m.cell > sheet.w)
      bad(`Animation "${name}" doesn't fit in sheet.png (${sheet.w}x${sheet.h}).`);
  }
}

// the pack's manifest, or throws an Error saying what's wrong
function readPack(dir) {
  let m;
  try {
    m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  } catch {
    throw new Error("manifest.json is missing or isn't valid JSON.");
  }
  const file = path.join(dir, 'sheet.png');
  const sheet = fs.existsSync(file) && pngSize(file);
  if (!sheet) throw new Error("sheet.png is missing or isn't a PNG.");
  checkManifest(m, sheet);
  return m;
}

module.exports = { readPack, checkManifest, pngSize };
