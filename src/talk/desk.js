// Things an answer leaves on your desktop: sticky notes the pet pins up (Sticky) and reminders the pet
// comes back with later (Reminder). Both are saved in settings, so they survive a restart.
const { BrowserWindow, ipcMain, screen, Notification } = require('electron');
const path = require('path');
const store = require('../settings');
const { fromWindow } = require('../windows');
const { settings } = store;

const COLORS = ['yellow', 'pink', 'blue', 'green'];
const NOTE_W = 190,
  NOTE_H = 150;
const notes = new Map(); // id -> BrowserWindow
const timers = new Map(); // reminder id -> timeout
let hooks = { act: () => {}, petBounds: () => null, petName: () => 'Pixpaw' };

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clean = (s, n) => String(s || '').slice(0, n);

// ---------- sticky notes ----------

let saveSoon = null;

function openNote(n) {
  // a note saved on a monitor that's gone comes back on the nearest one
  const wa = screen.getDisplayNearestPoint({ x: n.x, y: n.y }).workArea;
  n.x = Math.min(Math.max(n.x, wa.x), wa.x + wa.width - NOTE_W);
  n.y = Math.min(Math.max(n.y, wa.y), wa.y + wa.height - NOTE_H);
  const win = new BrowserWindow({
    x: n.x,
    y: n.y,
    width: NOTE_W,
    height: NOTE_H,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, '..', 'sticky-preload.js') },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, '..', 'sticky.html'), { query: { id: n.id, text: n.text, color: n.color } });
  win.on('moved', () => {
    const [x, y] = win.getPosition();
    const saved = settings.talkStickies.find((s) => s.id === n.id);
    if (saved) Object.assign(saved, { x, y });
    clearTimeout(saveSoon);
    saveSoon = setTimeout(() => store.save(), 500); // not on every move: antivirus can hold the file on Windows
  });
  win.on('closed', () => notes.delete(n.id));
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    win.showInactive();
    win.moveTop();
  });
  notes.set(n.id, win);
}

const MAX_NOTES = 12,
  MAX_REMINDERS = 20;

function addSticky(text, color) {
  if (settings.talkStickies.length >= MAX_NOTES) return hooks.act({ say: 'no room for more notes!', secs: 3, anim: 'cry' });
  const pb = hooks.petBounds();
  const wa = pb ? screen.getDisplayMatching(pb).workArea : screen.getPrimaryDisplay().workArea;
  // fan new notes out along the top right, so they don't pile on each other
  const i = settings.talkStickies.length % 6;
  const n = {
    id: newId(),
    text: clean(text, 200),
    color: COLORS.includes(color) ? color : 'yellow',
    x: Math.round(wa.x + wa.width - NOTE_W - 30 - (i % 3) * (NOTE_W + 14)),
    y: Math.round(wa.y + 30 + Math.floor(i / 3) * (NOTE_H + 14)),
  };
  settings.talkStickies.push(n);
  store.save();
  openNote(n);
  hooks.act({ say: 'pinned it up!', secs: 3, anim: 'play', sound: 'smile' });
}

function removeSticky(id) {
  settings.talkStickies = settings.talkStickies.filter((s) => s.id !== id);
  store.save();
  const win = notes.get(id);
  notes.delete(id);
  if (win && !win.isDestroyed()) win.close();
}

// ---------- reminders ----------

function fire(r) {
  timers.delete(r.id);
  settings.talkReminders = settings.talkReminders.filter((x) => x.id !== r.id);
  store.save();
  hooks.act({ say: r.text.length > 26 ? 'psst! reminder!' : r.text, secs: 8, anim: 'wave', sound: 'warn', hold: false });
  if (Notification.isSupported()) new Notification({ title: `${hooks.petName()} says`, body: r.text }).show();
}

function schedule(r) {
  // setTimeout tops out near 24.8 days; reminders are capped far below that
  timers.set(
    r.id,
    setTimeout(() => fire(r), Math.max(0, r.at - Date.now())),
  );
}

function addReminder(minutes, text) {
  if (settings.talkReminders.length >= MAX_REMINDERS) return null;
  const mins = Math.min(24 * 60, Math.max(0.1, Number(minutes) || 0));
  const r = { id: newId(), at: Date.now() + mins * 60000, text: clean(text, 140) || 'Reminder' };
  settings.talkReminders.push(r);
  store.save();
  schedule(r);
  hooks.act({ say: `ok! in ${mins < 1 ? Math.round(mins * 60) + 's' : Math.round(mins) + ' min'}`, secs: 3, anim: 'smile' });
  return r.id;
}

function cancelReminder(id) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  settings.talkReminders = settings.talkReminders.filter((x) => x.id !== id);
  store.save();
}

// ---------- wiring ----------

function init(h) {
  hooks = { ...hooks, ...h };
  if (!Array.isArray(settings.talkStickies)) settings.talkStickies = [];
  if (!Array.isArray(settings.talkReminders)) settings.talkReminders = [];
  for (const n of settings.talkStickies) openNote(n);
  // a reminder that came due while the app was closed fires a few seconds after start
  for (const r of settings.talkReminders) schedule({ ...r, at: Math.max(r.at, Date.now() + 5000) });
  ipcMain.on('sticky-close', (e, id) => fromWindow(e, notes.get(id)) && removeSticky(id));
}

module.exports = { init, addSticky, removeSticky, addReminder, cancelReminder, COLORS };
