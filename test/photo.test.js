// No real photo, saved account or provider. Exercise the window boundaries in main.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { tmpDir } = require('./helpers');

const dir = tmpDir(),
  ipc = {};
const picked = 'chosen.png';
class Window extends EventEmitter {
  webContents = { mainFrame: {}, send() {}, setWindowOpenHandler() {} };
  isDestroyed = () => false;
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  setIgnoreMouseEvents() {}
  loadFile() {}
}
const from = (win) => ({ sender: win.webContents, senderFrame: win.webContents.mainFrame });

require.cache[require.resolve('electron')] = {
  exports: {
    app: { getPath: () => dir },
    BrowserWindow: Window,
    shell: {},
    ipcMain: { on: (k, fn) => (ipc[k] = fn), handle: (k, fn) => (ipc[k] = fn) },
    dialog: { showOpenDialog: async () => ({ filePaths: [picked] }) },
    nativeImage: { createFromPath: () => ({ resize: () => ({ toDataURL: () => 'tiny preview' }) }) },
    safeStorage: { isEncryptionAvailable: () => false },
  },
};
const windows = require('../src/windows');
const { settings } = require('../src/settings');
const threads = require('node:worker_threads');
const jobs = require('../src/ai-jobs');
jobs.init({ update: () => {} });
windows.createPetWindow();
windows.openSetup();
windows.openNewPet();
const setup = from(windows.setupWindow()),
  form = from(windows.newPetWindow());
const account = '1'.repeat(32);

test('only the setup window can read or change the Cloudflare account', () => {
  assert.equal(ipc['cf-current'](form), false);
  assert.equal(ipc['cf-save'](form, account, 'test').ok, false);
  assert.equal(ipc['cf-save']({ ...setup, senderFrame: {} }, account, 'test').ok, false);
  assert.equal(ipc['cf-save'](setup, 'bad', 'test').ok, false);
  assert.equal(settings.cfAccountId, '');
});

test('only the photo chosen in the native picker can be sent for drawing', async (t) => {
  let data;
  t.mock.method(threads, 'Worker', function (file, options) {
    data = options.workerData;
    return new EventEmitter();
  });
  // Load the job module with a fake worker.
  delete require.cache[require.resolve('../src/ai-jobs')];
  require('../src/ai-jobs').init({ update: () => {} });
  settings.cfAccountId = account;
  settings.cfToken = 'plain:test';
  const options = { photo: 'another.png', species: 'cat', details: '', name: 'Mango', quality: 'standard' };
  assert.equal(await ipc['np-pick-photo'](setup), null);
  ipc['np-start'](form, options);
  assert.equal(data, undefined);
  const preview = await ipc['np-pick-photo'](form);
  assert.equal(preview.thumb, 'tiny preview');
  assert.equal(preview.path, undefined);
  ipc['np-start'](setup, options);
  assert.equal(data, undefined);
  ipc['np-start'](form, options);
  assert.equal(data.photo, picked);
});
