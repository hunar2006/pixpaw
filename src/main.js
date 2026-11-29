// Electron main process: starts the app and holds the actions the menu and the AI jobs share.
const { app, ipcMain, screen, powerMonitor, dialog } = require('electron');
const path = require('path');
const { Worker } = require('worker_threads');
const store = require('./settings');
const { settings, publicSettings } = store;
const { petsDir, loadPet, slug, freeId, importPack, exportPack } = require('./pets');
const { createPetWindow, petWindow, say, openSetup, openNewPet, newPetWindow } = require('./windows');
const menu = require('./menu');
const aiJobs = require('./ai-jobs');

if (!app.requestSingleInstanceLock()) app.quit();

// ---------- actions ----------

function update(patch) {
  Object.assign(settings, patch);
  store.save();
  petWindow().webContents.send('settings', publicSettings());
  menu.refreshTray();
}

function setPet(id) {
  settings.pet = id;
  store.save();
  petWindow().webContents.send('pet', loadPet(id));
  menu.refreshTray();
}

function setHidden(hidden) {
  settings.hidden = hidden;
  store.save();
  if (hidden) petWindow().hide(); else petWindow().showInactive();
  menu.refreshTray();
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
  say('drawing you...');
  const worker = new Worker(path.join(__dirname, 'gen-worker.js'), { workerData: { file, dir, name } });
  worker.once('message', (m) => {
    if (m.ok) { setPet(id); say('ta-da!'); }
    else dialog.showErrorBox("Couldn't make a pet", m.error);
  });
  worker.once('error', (e) => dialog.showErrorBox("Couldn't make a pet", e.message));
}

menu.init({
  newPetFromPhoto, newAiPet: aiJobs.newAiPet, update, setPet, setHidden,
  importPack: async () => { const id = await importPack(); if (id) setPet(id); },
  exportPack: () => exportPack(settings.pet),
});
aiJobs.init({ update, setPet, setHidden });

// ---------- pet window ----------

ipcMain.handle('init', () => ({ pet: loadPet(settings.pet), settings: publicSettings(), workArea: screen.getPrimaryDisplay().workArea }));
ipcMain.handle('idle', () => powerMonitor.getSystemIdleTime());
ipcMain.handle('work-area', (_e, x, y) => screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea);
ipcMain.on('move', (_e, x, y) => petWindow().setPosition(Math.round(x), Math.round(y)));
ipcMain.on('resize', (_e, w, h) => { const win = petWindow(); const [x, y] = win.getPosition(); win.setBounds({ x, y, width: Math.round(w), height: Math.round(h) }); });
ipcMain.on('ignore', (_e, v) => petWindow().setIgnoreMouseEvents(!!v, { forward: true }));
ipcMain.on('menu', () => menu.popup(petWindow()));

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.hide();
  store.load();
  createPetWindow();
  menu.refreshTray();
  selfTest();
  screen.on('display-metrics-changed', () => petWindow().webContents.send('work-area', screen.getPrimaryDisplay().workArea));
});
// dev only: PIXPAW_SELFTEST_SETUP=1 opens the key window, PIXPAW_SELFTEST_MOCK=photo runs a mock AI pet
function selfTest() {
  if (process.env.PIXPAW_SELFTEST_SETUP) openSetup();
  if (process.env.PIXPAW_SELFTEST_NEWPET) {
    openNewPet();
    newPetWindow().webContents.once('did-finish-load', () => setTimeout(() => newPetWindow().webContents.executeJavaScript(
      `document.getElementById('go').disabled = false; photo = ${JSON.stringify(process.env.PIXPAW_SELFTEST_NEWPET)}; document.getElementById('go').click();`), 4000));
  }
  const photo = process.env.PIXPAW_SELFTEST_MOCK;
  if (!photo) return;
  const id = freeId('selftest'), dir = path.join(petsDir(), id);
  const worker = new Worker(path.join(__dirname, 'ai-worker.js'), { workerData: { photo, outDir: dir, name: 'Selftest', species: 'cat', quality: process.env.PIXPAW_SELFTEST_QUALITY || 'high', useMock: true } });
  worker.on('message', (m) => {
    if (m.type === 'progress') { console.log(`SELFTEST progress ${m.done}/${m.total} ${m.label}`); say({ text: `drawing ${m.label} (${m.done}/${m.total})`, secs: 60 }); }
    if (m.type === 'done') { setPet(id); console.log('SELFTEST done, pet =', settings.pet); }
    if (m.type === 'error') console.log('SELFTEST error', m.message);
  });
}

app.on('second-instance', () => setHidden(false));
app.on('window-all-closed', () => { const win = petWindow(); if (!win || win.isDestroyed()) app.quit(); });
