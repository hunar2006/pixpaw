const { app, BrowserWindow, ipcMain, screen, powerMonitor, Menu, Tray, dialog, nativeImage, shell, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { estimate } = require('./ai');
const { spawn } = require('child_process');

const BUNDLED = path.join(__dirname, '..', 'assets', 'pets');
const userDir = () => app.getPath('userData');
const petsDir = () => path.join(userDir(), 'pets');
const settingsFile = () => path.join(userDir(), 'settings.json');
const AI_SCRIPT = path.join(__dirname, '..', 'ai', 'pixpaw_ai.py');
const SPECIES = ['Cat', 'Dog', 'Hamster', 'Rabbit', 'Person', 'Other'];
const DEFAULTS = {
  pet: 'kitten', size: 3, roam: true, sound: true, hidden: false,
  aiBackend: 'cloudflare', cfAccountId: '', cfToken: '', python: process.platform === 'win32' ? 'python' : 'python3',
};

let win, tray, settings, setupWin, newPetWin, aiJob = null, aiBusy = false;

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

const publicSettings = () => { const { cfToken, cfAccountId, ...rest } = settings; return rest; };

function update(patch) {
  Object.assign(settings, patch);
  saveSettings();
  win.webContents.send('settings', publicSettings());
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

// ---------- AI pets ----------
// Cloudflare (default): runs in the app, no Python. Local GPU: runs ai/pixpaw_ai.py.

function cfCreds() {
  if (!settings.cfAccountId || !settings.cfToken) return null;
  try {
    const token = settings.cfToken.startsWith('enc:')
      ? safeStorage.decryptString(Buffer.from(settings.cfToken.slice(4), 'base64'))
      : settings.cfToken.slice(6);  // 'plain:' when the OS has no keychain
    return { accountId: settings.cfAccountId, token };
  } catch { return null; }
}

function openSetup() {
  if (setupWin && !setupWin.isDestroyed()) return setupWin.focus();
  setupWin = new BrowserWindow({
    width: 500, height: 500, resizable: false, minimizable: false, maximizable: false,
    title: 'Set up AI pets', autoHideMenuBar: true, backgroundColor: '#fbf7ee',
    webPreferences: { preload: path.join(__dirname, 'setup-preload.js') },
  });
  setupWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/(dash\.)?cloudflare\.com\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  setupWin.loadFile(path.join(__dirname, 'setup.html'));
}

ipcMain.handle('cf-current', () => ({ accountId: settings.cfAccountId, hasToken: !!settings.cfToken }));
ipcMain.handle('cf-save', (_e, accountId, token) => {
  if (!token && !settings.cfToken) return { ok: false, error: 'Paste your API token.' };
  settings.cfAccountId = accountId;
  if (token) {
    settings.cfToken = safeStorage.isEncryptionAvailable()
      ? 'enc:' + safeStorage.encryptString(token).toString('base64')
      : 'plain:' + token;
  }
  update({ aiBackend: 'cloudflare' });
  win.webContents.send('say', 'ready to draw!');
  return { ok: true };
});

async function pickPhotoAndSpecies() {
  const r = await dialog.showOpenDialog({
    title: 'Pick one clear photo of your pet',
    filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const pick = await dialog.showMessageBox({
    message: "What's in the photo?", buttons: [...SPECIES, 'Cancel'], cancelId: SPECIES.length, noLink: true,
  });
  if (pick.response === SPECIES.length) return null;
  const file = r.filePaths[0];
  const name = path.basename(file, path.extname(file));
  const id = freeId(slug(name));
  return {
    file, name, id, dir: path.join(petsDir(), id),
    species: pick.response === SPECIES.length - 1 ? 'pet' : SPECIES[pick.response].toLowerCase(),
  };
}

// the New AI pet window (Cloudflare): photo, species, details, quality, then pick a base drawing
function openNewPet() {
  if (newPetWin && !newPetWin.isDestroyed()) return newPetWin.focus();
  newPetWin = new BrowserWindow({
    width: 480, height: 640, resizable: false, minimizable: false, maximizable: false,
    title: 'New AI pet', autoHideMenuBar: true, backgroundColor: '#fbf7ee',
    webPreferences: { preload: path.join(__dirname, 'newpet-preload.js') },
  });
  newPetWin.loadFile(path.join(__dirname, 'newpet.html'));
}
const toNewPet = (channel, v) => { if (newPetWin && !newPetWin.isDestroyed()) newPetWin.webContents.send(`np-${channel}`, v); };

ipcMain.handle('np-estimates', () => ({ high: estimate('high'), standard: estimate('standard') }));
ipcMain.handle('np-pick-photo', async () => {
  const r = await dialog.showOpenDialog(newPetWin, {
    title: 'Pick one clear photo of your pet',
    filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const file = r.filePaths[0];
  const thumb = nativeImage.createFromPath(file).resize({ width: 160 }).toDataURL();
  return { path: file, thumb, name: path.basename(file, path.extname(file)).replace(/[_-]+/g, ' ').slice(0, 40) };
});
ipcMain.on('np-start', (_e, opts) => {
  if (aiBusy) return toNewPet('error', 'Already drawing a pet. Wait for it to finish.');
  const fake = !!process.env.PIXPAW_SELFTEST_FAKE_AI;  // dev only
  const creds = cfCreds();
  if (!creds && !fake) return toNewPet('error', 'Set up your Cloudflare key first: right click the pet → AI settings → Set up Cloudflare key.');
  const id = freeId(slug(opts.name)), dir = path.join(petsDir(), id);
  aiBusy = true;
  if (settings.hidden) setHidden(false);
  const status = (text) => win.webContents.send('say', { text, secs: 900 });
  status('drawing...');
  const worker = new Worker(path.join(__dirname, 'ai-worker.js'), {
    workerData: { photo: opts.photo, outDir: dir, name: opts.name, species: opts.species, details: opts.details, quality: opts.quality, creds, interactive: true, useMock: fake },
  });
  aiJob = worker;
  const end = () => { aiBusy = false; aiJob = null; };
  worker.on('message', (m) => {
    if (m.type === 'progress') {
      toNewPet('progress', m);
      status(m.done === m.total ? 'almost done...' : `${m.label} (${m.done}/${m.total})`);
    } else if (m.type === 'pick') {
      if (newPetWin && !newPetWin.isDestroyed()) {
        toNewPet('pick', m); status('pick your favorite!');
        if (fake) setTimeout(() => newPetWin.webContents.executeJavaScript("document.querySelector('#cands button:nth-child(2)').click()"), 8000);
      }
      else worker.postMessage({ index: 0 });  // window closed: keep the first drawing
    } else if (m.type === 'done') {
      end(); setPet(id); win.webContents.send('say', 'ta-da!'); toNewPet('done');
    } else if (m.type === 'error') {
      end(); fs.rmSync(dir, { recursive: true, force: true }); win.webContents.send('say', 'oops'); toNewPet('error', m.message);
      if (!newPetWin || newPetWin.isDestroyed()) dialog.showErrorBox('AI pet failed', m.message);
    }
  });
  worker.once('error', (e) => { end(); toNewPet('error', e.message); });
});
ipcMain.on('np-picked', (_e, index) => { if (aiJob) aiJob.postMessage({ index }); });

async function newAiPet() {
  if (aiBusy) return win.webContents.send('say', 'still drawing...');
  if (settings.aiBackend === 'cloudflare') {
    if (!cfCreds()) { win.webContents.send('say', 'set me up first!'); return openSetup(); }
    return openNewPet();
  }
  const job = await pickPhotoAndSpecies();
  if (!job) return;
  if (settings.hidden) setHidden(false);
  aiBusy = true;
  const status = (text) => win.webContents.send('say', { text, secs: 900 });
  const finish = (ok, error) => {
    aiBusy = false;
    if (ok) { setPet(job.id); win.webContents.send('say', 'ta-da!'); return; }
    win.webContents.send('say', 'oops');
    fs.rmSync(job.dir, { recursive: true, force: true });
    dialog.showErrorBox('AI pet failed', error);
  };
  status('getting ready to draw...');

  let tail = '';
  const child = spawn(settings.python, [AI_SCRIPT, job.file, job.dir, '--species', job.species, '--name', job.name, '--backend', 'local'], { windowsHide: true });
  child.stdout.on('data', (d) => {
    for (const line of d.toString().split(/\r?\n/)) {
      const m = line.match(/^PROGRESS (\d+)\/(\d+) (.*)/);
      if (m) status(m[1] === m[2] ? 'almost done...' : `drawing ${m[3]} (${m[1]}/${m[2]})`);
      else if (line.trim()) tail = (tail + '\n' + line).slice(-1500);
    }
  });
  child.stderr.on('data', (d) => { tail = (tail + d).slice(-1500); });
  child.on('error', (e) => finish(false, `Couldn't run "${settings.python}": ${e.message}\n\nThe local GPU option needs Python 3.10+ and the packages in ai/requirements.txt.`));
  child.on('close', (code) => { if (code !== null) finish(code === 0, tail.trim() || `exit code ${code}`); });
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
    { label: 'Quick pet from photo (no AI)…', click: newPetFromPhoto },
    { label: 'New AI pet from photo…', click: newAiPet },
    { label: 'AI settings', submenu: [
      { label: 'Set up Cloudflare key…', click: openSetup },
      { type: 'separator' },
      { label: 'Draw with Cloudflare (no setup beyond the key)', type: 'radio', checked: settings.aiBackend === 'cloudflare', click: () => update({ aiBackend: 'cloudflare' }) },
      { label: 'Draw with my GPU (needs Python)', type: 'radio', checked: settings.aiBackend === 'local', click: () => update({ aiBackend: 'local' }) },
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

ipcMain.handle('init', () => ({ pet: loadPet(settings.pet), settings: publicSettings(), workArea: screen.getPrimaryDisplay().workArea }));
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
  selfTest();
  screen.on('display-metrics-changed', () => win.webContents.send('work-area', screen.getPrimaryDisplay().workArea));
});
// dev only: PIXPAW_SELFTEST_SETUP=1 opens the key window, PIXPAW_SELFTEST_MOCK=photo runs a mock AI pet
function selfTest() {
  if (process.env.PIXPAW_SELFTEST_SETUP) openSetup();
  if (process.env.PIXPAW_SELFTEST_NEWPET) {
    openNewPet();
    newPetWin.webContents.once('did-finish-load', () => setTimeout(() => newPetWin.webContents.executeJavaScript(
      `document.getElementById('go').disabled = false; photo = ${JSON.stringify(process.env.PIXPAW_SELFTEST_NEWPET)}; document.getElementById('go').click();`), 4000));
  }
  const photo = process.env.PIXPAW_SELFTEST_MOCK;
  if (!photo) return;
  const id = freeId('selftest'), dir = path.join(petsDir(), id);
  const worker = new Worker(path.join(__dirname, 'ai-worker.js'), { workerData: { photo, outDir: dir, name: 'Selftest', species: 'cat', quality: process.env.PIXPAW_SELFTEST_QUALITY || 'high', useMock: true } });
  worker.on('message', (m) => {
    if (m.type === 'progress') { console.log(`SELFTEST progress ${m.done}/${m.total} ${m.label}`); win.webContents.send('say', { text: `drawing ${m.label} (${m.done}/${m.total})`, secs: 60 }); }
    if (m.type === 'done') { setPet(id); console.log('SELFTEST done, pet =', settings.pet); }
    if (m.type === 'error') console.log('SELFTEST error', m.message);
  });
}

app.on('second-instance', () => setHidden(false));
app.on('window-all-closed', () => { if (!win || win.isDestroyed()) app.quit(); });
