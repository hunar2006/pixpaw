// User settings, kept in settings.json in the app's user data folder.
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  pet: 'kitten',
  size: 3,
  roam: true,
  sound: true,
  hidden: false,
  aiBackend: 'cloudflare',
  cfAccountId: '',
  cfToken: '',
  python: process.platform === 'win32' ? 'python' : 'python3',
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

// what the pet window may see: everything but the Cloudflare key
const publicSettings = () => {
  const { cfToken, cfAccountId, ...rest } = settings;
  return rest;
};

function cfCreds() {
  if (!settings.cfAccountId || !settings.cfToken) return null;
  try {
    const token = settings.cfToken.startsWith('enc:')
      ? safeStorage.decryptString(Buffer.from(settings.cfToken.slice(4), 'base64'))
      : settings.cfToken.slice(6); // 'plain:' when the OS has no keychain
    return { accountId: settings.cfAccountId, token };
  } catch {
    return null;
  }
}

function setCfToken(token) {
  settings.cfToken = safeStorage.isEncryptionAvailable()
    ? 'enc:' + safeStorage.encryptString(token).toString('base64')
    : 'plain:' + token;
}

module.exports = { settings, load, save, publicSettings, cfCreds, setCfToken };
