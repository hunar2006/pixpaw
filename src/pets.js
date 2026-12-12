// Pets on disk: the bundled ones in assets/pets and the user's own in <userData>/pets.
const { app, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { readPack } = require('./pack');

const BUNDLED = path.join(__dirname, '..', 'assets', 'pets');
const petsDir = () => path.join(app.getPath('userData'), 'pets');

function listPets() {
  const pets = Object.create(null);
  for (const root of [BUNDLED, petsDir()]) {
    if (!fs.existsSync(root)) continue;
    for (const id of fs.readdirSync(root)) {
      const dir = path.join(root, id);
      try {
        pets[id] = { dir, name: readPack(dir).name || id };
      } catch {
        /* not a pet, or one the pet window couldn't draw */
      }
    }
  }
  return pets;
}

function loadPet(id) {
  const pets = listPets();
  const pid = pets[id] ? id : pets.mango ? 'mango' : Object.keys(pets)[0];
  if (!pid) {
    dialog.showErrorBox(
      'No pets found',
      `Pixpaw couldn't find any pets in:\n${BUNDLED}\n${petsDir()}\n\nRun "npm run build-kitten" to rebuild the starter kitten.`,
    );
    app.quit();
    return null;
  }
  const { dir } = pets[pid];
  return {
    id: pid,
    manifest: JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')),
    sheet: 'data:image/png;base64,' + fs.readFileSync(path.join(dir, 'sheet.png')).toString('base64'),
  };
}

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'pet';
function freeId(base) {
  const taken = listPets();
  let id = base,
    n = 2;
  // a folder with no finished pet yet may belong to a job that's still drawing
  while (taken[id] || fs.existsSync(path.join(petsDir(), id))) id = `${base}-${n++}`;
  return id;
}

// a free id whose folder is created at once, so a job started at the same time can't get it too
function claimId(base) {
  const id = freeId(base);
  fs.mkdirSync(path.join(petsDir(), id), { recursive: true });
  return id;
}

// asks for a pet pack folder and copies it in; returns the new pet's id, or null
async function importPack() {
  const r = await dialog.showOpenDialog({ title: 'Pick a pet pack folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  let m;
  try {
    m = readPack(src);
  } catch (e) {
    dialog.showErrorBox(
      'Not a pet pack',
      `${e.message}\n\nA pet pack is a folder with a manifest.json and a sheet.png. The README describes the format.`,
    );
    return null;
  }
  const id = freeId(slug(m.name || path.basename(src)));
  try {
    fs.cpSync(src, path.join(petsDir(), id), { recursive: true });
  } catch (e) {
    fs.rmSync(path.join(petsDir(), id), { recursive: true, force: true });
    dialog.showErrorBox("Couldn't import the pet pack", e.message);
    return null;
  }
  return id;
}

async function exportPack(petId) {
  const pets = listPets();
  const pid = pets[petId] ? petId : pets.mango ? 'mango' : 'kitten';
  const r = await dialog.showOpenDialog({ title: 'Export pet pack to...', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  const dest = path.join(r.filePaths[0], pid);
  fs.cpSync(pets[pid].dir, dest, { recursive: true });
  shell.showItemInFolder(dest);
}

module.exports = { petsDir, listPets, loadPet, slug, freeId, claimId, importPack, exportPack };
