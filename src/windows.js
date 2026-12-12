// The app's windows: the transparent pet window, the Cloudflare key window and the New AI pet window.
const { BrowserWindow, shell } = require('electron');
const path = require('path');
const store = require('./settings');
const { settings } = store;

let win, setupWin, newPetWin;

// Only ready desktop windows take part. Closing a card removes it permanently.
// Hiding leaves timers, notes and checklists intact and lets users clear a presentation in one click.
const desktop = new Map();
function onDesktop(w, onShow) {
  w.once('closed', () => desktop.delete(w));
  w.once('ready-to-show', () => {
    if (w.isDestroyed()) return;
    const show = () => {
      w.showInactive();
      onShow?.();
    };
    desktop.set(w, show);
    if (!settings.hidden) show();
  });
}

function refreshDesktop() {
  for (const [w, show] of desktop) {
    if (w.isDestroyed()) continue;
    if (settings.hidden) w.hide();
    else show();
  }
  if (!settings.hidden && desktop.has(win)) win.moveTop();
}

function createPetWindow() {
  win = new BrowserWindow({
    width: 200,
    height: 230,
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.setAlwaysOnTop(true, process.platform === 'darwin' ? 'floating' : 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'index.html'));
  onDesktop(win);
  return win;
}

const petWindow = () => win;

// tell the pet to do something ({ say, anim, wear, wearGrid, ... }); a hat it puts on is remembered across restarts
const HAT_NAMES = ['party', 'crown', 'santa', 'wizard', 'bow', 'flower'];
function petAct(a) {
  if (!win || win.isDestroyed() || !a) return;
  if (a.restoreHat) {
    a = settings.hat === 'custom' ? { wearGrid: settings.hatGrid } : { wear: settings.hat };
  } else if ('wear' in a) {
    settings.hat = HAT_NAMES.includes(a.wear) ? a.wear : null;
    settings.hatGrid = null;
    store.save();
  } else if (!a.preview && Array.isArray(a.wearGrid) && a.wearGrid.some((r) => /[^.]/.test(r))) {
    settings.hat = 'custom';
    settings.hatGrid = a.wearGrid.slice(0, 10).map((r) => String(r).slice(0, 12));
    store.save();
  }
  win.webContents.send('act', a);
}
const fromWindow = (e, w) => !!w && !w.isDestroyed() && e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame;

// speech bubble over the pet: a string, or { text, secs }
const say = (msg) => win.webContents.send('say', msg);

function openSetup() {
  if (setupWin && !setupWin.isDestroyed()) return setupWin.focus();
  setupWin = new BrowserWindow({
    width: 500,
    height: 500,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: 'Set up AI pets',
    autoHideMenuBar: true,
    backgroundColor: '#fbf7ee',
    webPreferences: { preload: path.join(__dirname, 'setup-preload.js') },
  });
  setupWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/(dash\.)?cloudflare\.com\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  setupWin.loadFile(path.join(__dirname, 'setup.html'));
}

// the New AI pet window (Cloudflare): photo, species, details, quality, then pick a base drawing
function openNewPet() {
  if (newPetWin && !newPetWin.isDestroyed()) return newPetWin.focus();
  newPetWin = new BrowserWindow({
    width: 480,
    height: 640,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: 'New AI pet',
    autoHideMenuBar: true,
    backgroundColor: '#fbf7ee',
    webPreferences: { preload: path.join(__dirname, 'newpet-preload.js') },
  });
  newPetWin.loadFile(path.join(__dirname, 'newpet.html'));
}

// the New AI pet window if it's open, else null
const newPetWindow = () => (newPetWin && !newPetWin.isDestroyed() ? newPetWin : null);
const toNewPet = (channel, v) => newPetWindow()?.webContents.send(`np-${channel}`, v);

module.exports = {
  petAct,
  createPetWindow,
  onDesktop,
  refreshDesktop,
  petWindow,
  fromWindow,
  say,
  openSetup,
  setupWindow: () => setupWin,
  openNewPet,
  newPetWindow,
  toNewPet,
};
