// The right click menu and the tray icon (both short; the home panel has the rest). main.js passes in the actions the menu items run.
const { app, Menu, Tray, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { settings } = require('./settings');
const { listPets } = require('./pets');

let tray, actions;

function init(a) {
  actions = a;
}

// kept short on purpose: everything else lives in the home panel (home-window.js)
function menuTemplate() {
  const { talk, openHome, setHidden, hotkey } = actions;
  const key = hotkey(); // the shortcut that actually registered, if any
  return [
    { label: 'Ask me anything…', ...(key ? { accelerator: key, registerAccelerator: false } : {}), click: talk },
    { label: 'Pets and settings…', click: openHome },
    { type: 'separator' },
    { label: settings.hidden ? 'Show all' : 'Hide all', click: () => setHidden(!settings.hidden) },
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
    // One click restores the desktop without stealing focus. The next opens Talk.
    tray.on('click', () => {
      if (settings.hidden) return actions.setHidden(false);
      actions.talk();
    });
  } else tray.setImage(trayIcon());
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

const popup = (win) => Menu.buildFromTemplate(menuTemplate()).popup({ window: win });

module.exports = { init, refreshTray, popup };
