const { app, BrowserWindow, ipcMain, screen, powerMonitor, Menu, Tray, dialog, nativeImage, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { spawn } = require('child_process');

const BUNDLED = path.join(__dirname, '..', 'assets', 'pets');
const userDir = () => app.getPath('userData');
const petsDir = () => path.join(userDir(), 'pets');
const settingsFile = () => path.join(userDir(), 'settings.json');
const AI_SCRIPT = path.join(__dirname, '..', 'ai', 'pixpaw_ai.py');
const SPECIES = ['Cat', 'Dog', 'Hamster', 'Rabbit', 'Person', 'Other'];
const DEFAULTS = {
  pet: 'kitten', size: 3, roam: true, sound: true, hidden: false,
  aiBackend: 'local', python: process.platform === 'win32' ? 'python' : 'python3',
};

let win, tray, settings, aiBusy = false;

if (!app.requestSingleInstanceLock()) app.quit();

// ---------- settings + pets ----------

function loadSettings() {
  try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { settings = { ...DEFAULTS }; }
}
function saveSettings() {
  fs.mkdirSync(userDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function listPets() {
  const pets = {};
  for (const root of [BUNDLED, petsDir()]) {
    if (!fs.existsSync(root)) continue;
    for (const id of fs.readdirSync(root)) {
      const dir = path.join(root, id);
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
        if (fs.existsSync(path.join(dir, 'sheet.png'))) pets[id] = { dir, name: m.name || id };
      } catch { /* not a pet */ }
    }
  }
  return pets;
}

function loadPet(id) {
  const pets = listPets();
  const pid = pets[id] ? id : pets.kitten ? 'kitten' : Object.keys(pets)[0];
  if (!pid) {
    dialog.showErrorBox('No pets found', `Pixpaw couldn't find any pets in:\n${BUNDLED}\n${petsDir()}\n\nRun "npm run build-kitten" to rebuild the starter kitten.`);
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

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pet';
function freeId(base) {
  const taken = listPets();
  let id = base, n = 2;
  while (taken[id]) id = `${base}-${n++}`;
  return id;
}

// ---------- actions ----------

function update(patch) {
  Object.assign(settings, patch);
  saveSettings();
  win.webContents.send('settings', settings);
  refreshTray();
}

function setPet(id) {
  settings.pet = id;
  saveSettings();
  win.webContents.send('pet', loadPet(id));
  refreshTray();
}

function setHidden(hidden) {
  settings.hidden = hidden;
  saveSettings();
  if (hidden) win.hide(); else win.showInactive();
  refreshTray();
}

async function newPetFromPhoto() {
  const r = await dialog.showOpenDialog({
    title: 'Pick one clear photo of your pet',
    filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return;
  const file = r.filePaths[0];
  const name = path.basename(file, path.extname(file));
  const id = freeId(slug(name));
  const dir = path.join(petsDir(), id);
  if (settings.hidden) setHidden(false);
  win.webContents.send('say', 'drawing you...');
  const worker = new Worker(path.join(__dirname, 'gen-worker.js'), { workerData: { file, dir, name } });
  worker.once('message', (m) => {
    if (m.ok) { setPet(id); win.webContents.send('say', 'ta-da!'); }
    else dialog.showErrorBox("Couldn't make a pet", m.error);
  });
  worker.once('error', (e) => dialog.showErrorBox("Couldn't make a pet", e.message));
}

// AI poses: runs ai/pixpaw_ai.py (FLUX.2 klein 4B, local GPU or your own Cloudflare account)
async function newAiPet() {
  if (aiBusy) return win.webContents.send('say', 'still drawing...');
  const r = await dialog.showOpenDialog({
    title: 'Pick one clear photo of your pet',
    filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return;
  const pickSpecies = await dialog.showMessageBox({
    message: "What's in the photo?", buttons: [...SPECIES, 'Cancel'], cancelId: SPECIES.length, noLink: true,
  });
  if (pickSpecies.response === SPECIES.length) return;
  const species = pickSpecies.response === SPECIES.length - 1 ? 'pet' : SPECIES[pickSpecies.response].toLowerCase();
  const file = r.filePaths[0];
  const name = path.basename(file, path.extname(file));
  const id = freeId(slug(name));
  const dir = path.join(petsDir(), id);
  if (settings.hidden) setHidden(false);

  aiBusy = true;
  let tail = '';
  const status = (text) => win.webContents.send('say', { text, secs: 600 });
  status('getting ready to draw...');
  const child = spawn(settings.python, [AI_SCRIPT, file, dir, '--species', species, '--name', name, '--backend', settings.aiBackend], { windowsHide: true });
  child.stdout.on('data', (d) => {
    for (const line of d.toString().split(/\r?\n/)) {
      const m = line.match(/^PROGRESS (\d+)\/(\d+) (.*)/);
      if (m) status(m[1] === m[2] ? 'almost done...' : `drawing ${m[3]} (${m[1]}/${m[2]})`);
      else if (line.trim()) tail = (tail + '\n' + line).slice(-1500);
    }
  });
  child.stderr.on('data', (d) => { tail = (tail + d).slice(-1500); });
  child.on('error', (e) => {
    aiBusy = false;
    win.webContents.send('say', 'oops');
    dialog.showErrorBox('AI generator', `Couldn't run "${settings.python}": ${e.message}\n\nInstall Python 3.10+ and the packages in ai/requirements.txt.`);
  });
  child.on('close', (code) => {
    aiBusy = false;
    if (code === 0) { setPet(id); win.webContents.send('say', 'ta-da!'); }
    else if (code !== null) {
      win.webContents.send('say', 'oops');
      fs.rmSync(dir, { recursive: true, force: true });
      dialog.showErrorBox('AI pet failed', tail.trim() || `exit code ${code}`);
    }
  });
}

async function importPack() {
  const r = await dialog.showOpenDialog({ title: 'Pick a pet pack folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  const src = r.filePaths[0];
  try {
    const m = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
    if (!fs.existsSync(path.join(src, 'sheet.png')) || !m.animations || !m.cell) throw new Error();
    const id = freeId(slug(m.name || path.basename(src)));
    fs.cpSync(src, path.join(petsDir(), id), { recursive: true });
    setPet(id);
  } catch {
    dialog.showErrorBox('Not a pet pack', 'The folder needs a manifest.json and a sheet.png.');
  }
}

async function exportPack() {
  const pets = listPets();
  const pid = pets[settings.pet] ? settings.pet : 'kitten';
  const r = await dialog.showOpenDialog({ title: 'Export pet pack to...', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  const dest = path.join(r.filePaths[0], pid);
  fs.cpSync(pets[pid].dir, dest, { recursive: true });
  shell.showItemInFolder(dest);
}

// ---------- menu + tray ----------

function menuTemplate() {
  const pets = listPets();
  return [
    { label: 'New pet from photo…', click: newPetFromPhoto },
    { label: 'New AI pet from photo (beta)…', click: newAiPet },
    { label: 'AI generator', submenu: [
      { label: 'Local GPU (FLUX.2 klein 4B)', type: 'radio', checked: settings.aiBackend === 'local', click: () => update({ aiBackend: 'local' }) },
      { label: 'Cloudflare (your free account)', type: 'radio', checked: settings.aiBackend === 'cloudflare', click: () => update({ aiBackend: 'cloudflare' }) },
    ] },
    { label: 'Pets', submenu: Object.entries(pets).map(([id, p]) => ({ label: p.name, type: 'radio', checked: id === settings.pet, click: () => setPet(id) })) },
    { label: 'Import pet pack…', click: importPack },
    { label: 'Export this pet…', click: exportPack },
    { type: 'separator' },
    { label: 'Size', submenu: [['Small', 2], ['Medium', 3], ['Large', 4]].map(([label, v]) => ({ label, type: 'radio', checked: settings.size === v, click: () => update({ size: v }) })) },
    { label: 'Roam around', type: 'checkbox', checked: settings.roam, click: (m) => update({ roam: m.checked }) },
    { label: 'Sounds', type: 'checkbox', checked: settings.sound, click: (m) => update({ sound: m.checked }) },
    { label: settings.hidden ? 'Show pet' : 'Hide pet', click: () => setHidden(!settings.hidden) },
    { label: 'Open pets folder', click: () => { fs.mkdirSync(petsDir(), { recursive: true }); shell.openPath(petsDir()); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ];
}

function trayIcon() {
  try {
    const pets = listPets();
    const p = pets[settings.pet] || pets.kitten;
    const m = JSON.parse(fs.readFileSync(path.join(p.dir, 'manifest.json'), 'utf8'));
    return nativeImage.createFromPath(path.join(p.dir, 'sheet.png'))
      .crop({ x: 0, y: 0, width: m.cell, height: m.cell })
      .resize({ width: 32, height: 32 });
  } catch { return nativeImage.createEmpty(); }
}

function refreshTray() {
  if (!tray) {
    tray = new Tray(trayIcon());
    tray.setToolTip('Pixpaw');
    tray.on('click', () => setHidden(!settings.hidden));
  } else tray.setImage(trayIcon());
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

// ---------- window ----------

function createWindow() {
  win = new BrowserWindow({
    width: 200, height: 230,
    transparent: true, frame: false, resizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: false,
    backgroundColor: '#00000000', show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => { if (!settings.hidden) win.showInactive(); });
}

ipcMain.handle('init', () => ({ pet: loadPet(settings.pet), settings, workArea: screen.getPrimaryDisplay().workArea }));
ipcMain.handle('idle', () => powerMonitor.getSystemIdleTime());
ipcMain.handle('work-area', (_e, x, y) => screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea);
ipcMain.on('move', (_e, x, y) => win.setPosition(Math.round(x), Math.round(y)));
ipcMain.on('resize', (_e, w, h) => { const [x, y] = win.getPosition(); win.setBounds({ x, y, width: Math.round(w), height: Math.round(h) }); });
ipcMain.on('ignore', (_e, v) => win.setIgnoreMouseEvents(!!v, { forward: true }));
ipcMain.on('menu', () => Menu.buildFromTemplate(menuTemplate()).popup({ window: win }));

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.hide();
  loadSettings();
  createWindow();
  refreshTray();
  screen.on('display-metrics-changed', () => win.webContents.send('work-area', screen.getPrimaryDisplay().workArea));
});
app.on('second-instance', () => setHidden(false));
app.on('window-all-closed', () => app.quit());
