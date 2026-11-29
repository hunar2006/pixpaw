// User settings, kept in settings.json in the app's user data folder.
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  pet: 'kitten', size: 3, roam: true, sound: true, hidden: false,
  aiBackend: 'cloudflare', cfAccountId: '', cfToken: '', python: process.platform === 'win32' ? 'python' : 'python3',
};

// one shared object: modules read and change it in place, then call save()
const settings = { ...DEFAULTS };

const userDir = () => app.getPath('userData');
const settingsFile = () => path.join(userDir(), 'settings.json');

function load() {
  try { Object.assign(settings, DEFAULTS, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); }
  catch { Object.assign(settings, DEFAULTS); }
}

function save() {
  fs.mkdirSync(userDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

// what the pet window may see: everything but the Cloudflare key
const publicSettings = () => { const { cfToken, cfAccountId, ...rest } = settings; return rest; };

function cfCreds() {
  if (!settings.cfAccountId || !settings.cfToken) return null;
  try {
    const token = settings.cfToken.startsWith('enc:')
      ? safeStorage.decryptString(Buffer.from(settings.cfToken.slice(4), 'base64'))
      : settings.cfToken.slice(6);  // 'plain:' when the OS has no keychain
    return { accountId: settings.cfAccountId, token };
  } catch { return null; }
}

function setCfToken(token) {
  settings.cfToken = safeStorage.isEncryptionAvailable()
    ? 'enc:' + safeStorage.encryptString(token).toString('base64')
    : 'plain:' + token;
}

module.exports = { settings, load, save, publicSettings, cfCreds, setCfToken };
