#!/usr/bin/env node
// node src/cli.js photo.jpg [name] [outDir]  -> makes a pet pack without opening the app
const path = require('path');
const { generate } = require('./generator');

const [photo, name, out] = process.argv.slice(2);
if (!photo) {
  console.log('usage: node src/cli.js photo.jpg [name] [outDir]');
  process.exit(1);
}
const petName = name || path.basename(photo, path.extname(photo));
const dir = out || path.join(process.cwd(), 'pets', petName.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
generate(photo, dir, petName);
console.log('pet pack written to', dir);
