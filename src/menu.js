// The right click menu and the tray icon. main.js passes in the actions the menu items run.
const { app, Menu, Tray, nativeImage, shell } = require('electron');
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

let tray, actions;

function init(a) {
  actions = a;
}

function menuTemplate() {
  const { newPetFromPhoto, newAiPet, update, setPet, setHidden, importPack, exportPack } = actions;
  const pets = listPets();
  return [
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
