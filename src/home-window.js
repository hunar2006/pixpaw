// The Pixpaw home panel: pets and settings in one small window, so the right click menu can stay short.
// main.js passes in the same actions the menu used to run.
const { app, BrowserWindow, ipcMain, nativeImage, shell, dialog, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { settings } = require('./settings');
const { petsDir, listPets } = require('./pets');
const { fromWindow, openSetup, petWindow } = require('./windows');

let win, actions;

// Start at login. Run from the repo (npm start), the OS has to launch the Electron binary with this app's
// folder as an argument; an installed build launches itself.
const loginOpts = () => (app.isPackaged ? {} : { path: process.execPath, args: [path.resolve(__dirname, '..')] });
const startsAtLogin = () => process.platform !== 'linux' && app.getLoginItemSettings(loginOpts()).openAtLogin;
const setStartAtLogin = (on) => app.setLoginItemSettings({ openAtLogin: on, ...loginOpts() });

// Windows: a Pixpaw shortcut (kitten icon) on the Desktop and in the Start menu, so no terminal is needed
function addShortcuts() {
  const icon = path.resolve(__dirname, '..', 'assets', 'icon.ico');
  const target = app.isPackaged
    ? { target: process.execPath }
    : { target: process.execPath, args: `"${path.resolve(__dirname, '..')}"` };
  const link = { ...target, icon, iconIndex: 0, description: 'Pixpaw desktop pet', cwd: path.resolve(__dirname, '..') };
  const startMenu = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const ok = [path.join(app.getPath('desktop'), 'Pixpaw.lnk'), path.join(startMenu, 'Pixpaw.lnk')].map((p) =>
    shell.writeShortcutLink(p, 'create', link),
  );
  return ok.every(Boolean);
}

// every pet with its sheet and idle row, so the page can animate the tiles
let petCache = new Map();
function petList() {
  const out = [];
  for (const [id, p] of Object.entries(listPets())) {
    try {
      const sheetFile = path.join(p.dir, 'sheet.png');
      const stamp = fs.statSync(sheetFile).mtimeMs;
      let hit = petCache.get(id);
      if (!hit || hit.stamp !== stamp || hit.dir !== p.dir) {
        const m = JSON.parse(fs.readFileSync(path.join(p.dir, 'manifest.json'), 'utf8'));
        const img = nativeImage.createFromPath(sheetFile);
        const idle = m.animations.idle || Object.values(m.animations)[0];
        // first opaque row of the idle frame, so the tiles can skip the empty air above the ears
        const { width } = img.getSize();
        const bmp = img.toBitmap();
        let top = 0;
        find: for (; top < m.cell; top++)
          for (let x = 0; x < m.cell; x++) if (bmp[((idle.row * m.cell + top) * width + x) * 4 + 3] > 0) break find;
        hit = {
          top,
          stamp,
          dir: p.dir,
          cell: m.cell,
          cols: Math.round(img.getSize().width / m.cell),
          row: idle.row,
          frames: idle.frames,
          sheet: img.toDataURL(),
        };
        petCache.set(id, hit);
      }
      const { stamp: _s, dir: _d, ...rest } = hit;
      // the old procedural kitten looks rough next to the drawn pets: only listed while it's the one you use
      if (id === 'kitten' && settings.pet !== 'kitten') continue;
      out.push({ id, name: p.name, ...rest });
    } catch {
      /* skip a broken pack */
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function state() {
  return {
    pet: settings.pet,
    size: settings.size,
    roam: settings.roam,
    sound: settings.sound,
    greet: settings.talkGreet !== false,
    hidden: settings.hidden,
    aiBackend: settings.aiBackend,
    talkProvider: settings.talkProvider,
    login: startsAtLogin(),
    platform: process.platform,
  };
}

const push = () => win && !win.isDestroyed() && win.webContents.send('home-state', state());

function open() {
  if (win && !win.isDestroyed()) {
    win.show();
    return win.focus();
  }
  // next to the pet, on its display
  const pb = petWindow().getBounds();
  const wa = screen.getDisplayMatching(pb).workArea;
  const W = 420,
    H = Math.min(600, wa.height - 20);
  let x = pb.x + pb.width + 8;
  if (x + W > wa.x + wa.width) x = pb.x - W - 8;
  x = Math.max(wa.x + 8, Math.min(x, wa.x + wa.width - W - 8));
  const y = Math.max(wa.y + 8, Math.min(pb.y + pb.height - H, wa.y + wa.height - H - 8));
  win = new BrowserWindow({
    x,
    y,
    width: W,
    height: H,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    title: 'Pixpaw',
    webPreferences: { preload: path.join(__dirname, 'home-preload.js') },
  });
  win.setAlwaysOnTop(true, 'screen-saver'); // above the pet and its cards
  win.loadFile(path.join(__dirname, 'home.html'));
  win.once('ready-to-show', () => win.show());
  win.on('blur', () => {
    // close when you click away, unless a dialog of ours took the focus
    setTimeout(() => {
      if (win && !win.isDestroyed() && !win.isFocused() && !dialogOpen) win.close();
    }, 150);
  });
}

let dialogOpen = false;
const withDialog = async (fn) => {
  dialogOpen = true;
  try {
    return await fn();
  } finally {
    dialogOpen = false;
    if (win && !win.isDestroyed()) win.focus();
  }
};

function init(a) {
  actions = a;
  const ok = (e) => fromWindow(e, win);
  ipcMain.handle('home-init', (e) => (ok(e) ? { pets: petList(), state: state() } : null));
  ipcMain.on('home-close', (e) => ok(e) && win.close());
  ipcMain.on('home-do', async (e, what, arg) => {
    if (!ok(e)) return;
    const { update, setPet, setHidden, talk, newPetFromPhoto, newAiPet, importPack, exportPack, talkSettings } = actions;
    switch (what) {
      case 'pet':
        if (typeof arg === 'string' && listPets()[arg]) setPet(arg);
        break;
      case 'size':
        if ([2, 3, 4].includes(arg)) update({ size: arg });
        break;
      case 'roam':
      case 'sound':
        update({ [what]: !!arg });
        break;
      case 'greet':
        update({ talkGreet: !!arg });
        break;
      case 'aiBackend':
        if (['cloudflare', 'local'].includes(arg)) update({ aiBackend: arg });
        break;
      case 'login':
        if (process.platform !== 'linux') setStartAtLogin(!!arg);
        break;
      case 'hat':
        if (['party', 'crown', 'santa', 'wizard', 'bow', 'flower', 'none'].includes(arg))
          petWindow().webContents.send(
            'act',
            arg === 'none'
              ? { wear: 'none', say: 'hat off!', secs: 2 }
              : { wear: arg, anim: 'smile', say: 'how do I look?', secs: 2.5, sound: 'smile' },
          );
        return;
      case 'hide':
        win.close();
        setHidden(true);
        return;
      case 'talk':
        win.close();
        talk();
        return;
      case 'talkSettings':
        win.close();
        talkSettings();
        return;
      case 'quickPet':
        await withDialog(newPetFromPhoto);
        break;
      case 'aiPet':
        win.close();
        newAiPet();
        return;
      case 'cfKey':
        win.close();
        openSetup();
        return;
      case 'import':
        await withDialog(importPack);
        break;
      case 'export':
        await withDialog(exportPack);
        break;
      case 'folder':
        fs.mkdirSync(petsDir(), { recursive: true });
        shell.openPath(petsDir());
        break;
      case 'shortcuts': {
        const done = addShortcuts();
        await withDialog(() =>
          dialog.showMessageBox(win, {
            message: done ? 'Added Pixpaw to your Desktop and Start menu.' : "Couldn't create the shortcuts.",
          }),
        );
        break;
      }
      case 'quit':
        app.quit();
        return;
    }
    if (win && !win.isDestroyed()) win.webContents.send('home-pets', petList());
    push();
  });
}

module.exports = { init, open, push };
