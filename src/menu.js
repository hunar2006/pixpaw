// The right click menu and the tray icon. main.js passes in the actions the menu items run.
const { app, Menu, Tray, nativeImage, shell, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { settings } = require('./settings');
const { petsDir, listPets } = require('./pets');
const { openSetup } = require('./windows');

// Start at login. Run from the repo (npm start), the OS has to launch the Electron binary with this app's
// folder as an argument; an installed build launches itself.
const loginOpts = () => (app.isPackaged ? {} : { path: process.execPath, args: [path.resolve(__dirname, '..')] });
const startsAtLogin = () => app.getLoginItemSettings(loginOpts()).openAtLogin;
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
  dialog.showMessageBox({
    message: ok.every(Boolean) ? 'Added Pixpaw to your Desktop and Start menu.' : "Couldn't create the shortcuts.",
  });
}

let tray, actions;

function init(a) {
  actions = a;
}

function menuTemplate() {
  const { newPetFromPhoto, newAiPet, talk, update, setPet, setHidden, importPack, exportPack } = actions;
  const pets = listPets();
  return [
    { label: 'Ask me anything…', accelerator: 'CommandOrControl+Shift+Space', registerAccelerator: false, click: talk },
    { type: 'separator' },
    { label: 'Quick pet from photo (no AI)…', click: newPetFromPhoto },
    { label: 'New AI pet from photo…', click: newAiPet },
    {
      label: 'AI settings',
      submenu: [
        { label: 'Set up Cloudflare key…', click: openSetup },
        { type: 'separator' },
        {
          label: 'Draw with Cloudflare (no setup beyond the key)',
          type: 'radio',
          checked: settings.aiBackend === 'cloudflare',
          click: () => update({ aiBackend: 'cloudflare' }),
        },
        {
          label: 'Draw with my NVIDIA GPU (run ai\\setup-gpu.ps1 once)',
          type: 'radio',
          checked: settings.aiBackend === 'local',
          click: () => update({ aiBackend: 'local' }),
        },
      ],
    },
    {
      label: 'Pets',
      submenu: Object.entries(pets).map(([id, p]) => ({
        label: p.name,
        type: 'radio',
        checked: id === settings.pet,
        click: () => setPet(id),
      })),
    },
    { label: 'Import pet pack…', click: importPack },
    { label: 'Export this pet…', click: exportPack },
    { type: 'separator' },
    {
      label: 'Size',
      submenu: [
        ['Small', 2],
        ['Medium', 3],
        ['Large', 4],
      ].map(([label, v]) => ({ label, type: 'radio', checked: settings.size === v, click: () => update({ size: v }) })),
    },
    { label: 'Roam around', type: 'checkbox', checked: settings.roam, click: (m) => update({ roam: m.checked }) },
    { label: 'Sounds', type: 'checkbox', checked: settings.sound, click: (m) => update({ sound: m.checked }) },
    { label: settings.hidden ? 'Show pet' : 'Hide pet', click: () => setHidden(!settings.hidden) },
    ...(process.platform === 'linux'
      ? []
      : [
          {
            label: process.platform === 'darwin' ? 'Open at login' : 'Start with Windows',
            type: 'checkbox',
            checked: startsAtLogin(),
            click: (m) => setStartAtLogin(m.checked),
          },
        ]),
    ...(process.platform === 'win32' ? [{ label: 'Add to Desktop and Start menu', click: addShortcuts }] : []),
    {
      label: 'Open pets folder',
      click: () => {
        fs.mkdirSync(petsDir(), { recursive: true });
        shell.openPath(petsDir());
      },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ];
}

function trayIcon() {
  try {
    const pets = listPets();
    const p = pets[settings.pet] || pets.kitten;
    const m = JSON.parse(fs.readFileSync(path.join(p.dir, 'manifest.json'), 'utf8'));
    return nativeImage
      .createFromPath(path.join(p.dir, 'sheet.png'))
      .crop({ x: 0, y: 0, width: m.cell, height: m.cell })
      .resize({ width: 32, height: 32 });
  } catch {
    return nativeImage.createEmpty();
  }
}

function refreshTray() {
  if (!tray) {
    tray = new Tray(trayIcon());
    tray.setToolTip('Pixpaw');
    tray.on('click', () => actions.setHidden(!settings.hidden));
  } else tray.setImage(trayIcon());
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

const popup = (win) => Menu.buildFromTemplate(menuTemplate()).popup({ window: win });

module.exports = { init, refreshTray, popup };
