// Electron main process: starts the app and holds the actions the menu and the AI jobs share.
const { app, ipcMain, screen, powerMonitor, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const store = require('./settings');
const { settings, publicSettings } = store;
const { petsDir, loadPet, slug, claimId, importPack, exportPack } = require('./pets');
const { createPetWindow, petWindow, fromWindow, refreshDesktop, say } = require('./windows');
const menu = require('./menu');
const home = require('./home-window');
const aiJobs = require('./ai-jobs');
const talk = require('./talk/session');

if (!app.requestSingleInstanceLock()) app.quit();
// Windows shows notifications (timer done, reminders) only for an app with an id; same as the build's appId
if (process.platform === 'win32') app.setAppUserModelId('dev.hunar.pixpaw');

// ---------- actions ----------

function update(patch) {
  Object.assign(settings, patch);
  store.save();
  petWindow().webContents.send('settings', publicSettings());
  menu.refreshTray();
  home.push();
}

function setPet(id) {
  settings.pet = id;
  store.save();
  petWindow().webContents.send('pet', loadPet(id));
  menu.refreshTray();
  talk.petChanged();
}

function setHidden(hidden) {
  settings.hidden = hidden;
  store.save();
  if (hidden) talk.closePanel();
  refreshDesktop();
  home.push();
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
  const id = claimId(slug(name));
  const dir = path.join(petsDir(), id);
  const fail = (error) => {
    fs.rmSync(dir, { recursive: true, force: true });
    dialog.showErrorBox("Couldn't make a pet", error);
  };
  if (settings.hidden) setHidden(false);
  say('drawing you...');
  const worker = new Worker(path.join(__dirname, 'gen-worker.js'), { workerData: { file, dir, name } });
  worker.once('message', (m) => {
    if (m.ok) {
      setPet(id);
      say('tada!');
    } else fail(m.error);
  });
  worker.once('error', (e) => fail(e.message));
}

const actions = {
  newPetFromPhoto,
  newAiPet: aiJobs.newAiPet,
  talk: () => talk.openPanel(),
  talkSettings: () => talk.openPanel({ settings: true }),
  openHome: () => home.open(),
  hotkey: () => talk.hotkeyLabel(),
  update,
  setPet,
  setHidden,
  importPack: async () => {
    const id = await importPack();
    if (id) setPet(id);
  },
  exportPack: () => exportPack(settings.pet),
};
menu.init(actions);
home.init(actions);
aiJobs.init({ update, setPet, setHidden });

// ---------- pet window ----------

const fromPet = (e) => fromWindow(e, petWindow());
const point = (x, y) => [x, y].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6);
ipcMain.handle(
  'init',
  (e) =>
    fromPet(e) && {
      pet: loadPet(settings.pet),
      settings: publicSettings(),
      workArea: screen.getPrimaryDisplay().workArea,
      hat: settings.hat || null,
      hatGrid: settings.hatGrid || null,
    },
);
ipcMain.handle('idle', (e) => fromPet(e) && powerMonitor.getSystemIdleTime());
ipcMain.handle('cursor', (e) => fromPet(e) && screen.getCursorScreenPoint());
ipcMain.handle(
  'work-area',
  (e, x, y) => fromPet(e) && point(x, y) && screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea,
);
ipcMain.on('move', (e, x, y) => {
  if (!fromPet(e) || !point(x, y)) return;
  // setBounds with the same size: setPosition slowly changes the window size at 125%+ scaling
  const win = petWindow();
  const [w, h] = petSize || win.getSize();
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
  talk.petMoved();
});
let petSize = null; // the size the pet page asked for (reading it back at 125%+ scaling can be off by a pixel)
ipcMain.on('resize', (e, w, h) => {
  if (!fromPet(e) || ![w, h].every((n) => Number.isInteger(n) && n > 0 && n <= 4096)) return;
  petSize = [Math.round(w), Math.round(h)];
  const win = petWindow();
  const [x, y] = win.getPosition();
  win.setBounds({ x, y, width: Math.round(w), height: Math.round(h) });
});
ipcMain.on('ignore', (e, v) => fromPet(e) && petWindow().setIgnoreMouseEvents(!!v, { forward: true }));
ipcMain.on('menu', (e) => fromPet(e) && menu.popup(petWindow()));

// every window shows only its own page: no navigating away and no new windows, unless a window says
// otherwise with its own handler (setup opens the Cloudflare links in the browser)
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.hide();
  store.load();
  createPetWindow();
  let greeted = settings.welcomed;
  const welcome = (hint) => {
    const w = petWindow();
    if (greeted || !w || w.isDestroyed() || (hint && !w.isVisible())) return;
    greeted = true;
    if (hint) w.webContents.send('act', { say: 'double click to talk!', secs: 7, anim: 'wave' });
    update({ welcomed: true });
  };
  talk.init({
    onOpen: () => {
      if (settings.hidden) setHidden(false);
      welcome(false);
    },
  });
  menu.refreshTray();
  // Start the hint only once the pet is visible. Never interrupt an early conversation.
  if (!greeted) petWindow().once('show', () => setTimeout(() => welcome(true), 1400));
  // floor and walls come from the display the pet is on; a removed display moves it to one that's left
  const sendWorkArea = () =>
    petWindow().webContents.send('work-area', screen.getDisplayMatching(petWindow().getBounds()).workArea);
  for (const e of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(e, sendWorkArea);
});

app.on('second-instance', () => setHidden(false));
app.on('window-all-closed', () => {
  const win = petWindow();
  if (!win || win.isDestroyed()) app.quit();
});
