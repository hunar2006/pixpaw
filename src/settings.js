// User settings, kept in settings.json in the app's user data folder.
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  pet: 'mango',
  size: 3,
  roam: true,
  sound: false,
  hidden: false,
  aiBackend: 'cloudflare',
  cfAccountId: '',
  cfToken: '',
  python: process.platform === 'win32' ? 'python' : 'python3',
  // Pixpaw Talk: which model answers. 'demo' streams canned answers and needs no key.
  talkProvider: 'demo',
  talkBaseUrl: '',
  talkModel: '',
  talkKey: '',
  talkStickies: [], // sticky notes the pet pinned up: { id, text, color, x, y }
  talkReminders: [], // { id, at, text }
  talkToys: [], // cards dropped on the desktop: { root, states, rect }
  talkPinned: [], // timers pinned at the top of the Talk panel: { label, endsAt, total }
  talkGreet: false, // once a day: 'morning! plan the day?' and 'wind down with me?'
  talkGreeted: {}, // slot -> the day it last said it
  hat: null, // the hat the pet has on: a name, or 'custom' with hatGrid rows
  hatGrid: null,
  welcomed: false, // the one time 'double click me!' hint was shown
};

// one shared object: modules read and change it in place, then call save()
const settings = { ...DEFAULTS };

const userDir = () => app.getPath('userData');
const settingsFile = () => path.join(userDir(), 'settings.json');

function load() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch (e) {
    // unreadable (cut short by a crash, or hand edited): move it aside so the next save doesn't destroy it
    if (e.code !== 'ENOENT')
      try {
        fs.renameSync(settingsFile(), settingsFile() + '.bad');
      } catch {
        /* keep going with defaults */
      }
  }
  Object.assign(settings, DEFAULTS, saved);
}

// write a temp file and rename it over settings.json, so a crash or power cut mid save can't leave half a file
function save() {
  fs.mkdirSync(userDir(), { recursive: true });
  const file = settingsFile(),
    tmp = file + '.tmp',
    text = JSON.stringify(settings, null, 2);
  fs.writeFileSync(tmp, text);
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, text);
    fs.rmSync(tmp, { force: true });
  } // Windows: antivirus can hold the file for a moment
}

// Keep model settings and the contents of notes, timers and cards out of the pet renderer.
const publicSettings = () => {
  const { sound, roam, size } = settings;
  return { sound, roam, size };
};

// secrets are stored encrypted with the OS keychain: 'enc:<base64>', or 'plain:<text>' when there is none
function getSecret(name) {
  const v = settings[name];
  if (!v) return '';
  try {
    return v.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')) : v.slice(6);
  } catch {
    return '';
  }
}

function setSecret(name, value) {
  settings[name] = safeStorage.isEncryptionAvailable()
    ? 'enc:' + safeStorage.encryptString(value).toString('base64')
    : 'plain:' + value;
}

function cfCreds() {
  if (!settings.cfAccountId || !settings.cfToken) return null;
  const token = getSecret('cfToken');
  return token ? { accountId: settings.cfAccountId, token } : null;
}

const setCfToken = (token) => setSecret('cfToken', token);

module.exports = { settings, load, save, publicSettings, cfCreds, setCfToken, getSecret, setSecret };
