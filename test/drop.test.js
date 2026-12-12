// Exercise the desktop while cards are still queued for their entrance. No timers or real windows.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { tmpDir } = require('./helpers');

const tmp = tmpDir();
const app = Object.assign(new EventEmitter(), { getPath: () => tmp });
const wa = { x: 0, y: 0, width: 1280, height: 720 };
require.cache[require.resolve('electron')] = {
  exports: {
    app,
    safeStorage: {},
    ipcMain: { handle() {}, on() {} },
    screen: { getDisplayNearestPoint: () => ({ workArea: wa }) },
    powerMonitor: {},
    BrowserWindow: class {},
    shell: {},
  },
};

const store = require('../src/settings');
const toys = require('../src/talk/toys');
const card = (id) => ({
  root: { type: 'element', typeName: 'Card', componentId: String(id) },
  states: {
    todo: { done: [true, false] },
    timer: { running: true, endsAt: Date.now() + 600000 },
    guard: { id: 'active', stopped: false, timerKey: 'timer' },
  },
  rect: { x: 90, y: 50, width: 320, height: 160 },
});

test('a quick quit cannot lose a saved card or a new drop, and overflow never evicts an existing timer', (t) => {
  t.mock.method(globalThis, 'setTimeout', () => 0);
  store.settings.talkToys = [card(0), card(1), card(2), card(3)];
  toys.init({});
  toys.restore();
  assert.equal(toys.count(), 4);
  assert.equal(toys.drop([card(4), card(5), card(6)], wa), false);
  assert.equal(toys.count(), 4);
  assert.ok(toys.drop([card(4), card(5)], wa));
  assert.equal(toys.drop([card(6)], wa), false);
  toys.guardEnded('active', 'fail');
  app.emit('before-quit');
  store.load();
  const saved = store.settings.talkToys;
  assert.deepEqual(
    saved.map((c) => c.root.componentId),
    ['0', '1', '2', '3', '4', '5'],
  );
  assert.ok(saved.every((c) => c.states.timer.running && c.states.todo.done[0] && !c.states.guard.id));
  assert.ok(saved[0].states.guard.waiting);
  assert.ok(saved[5].states.guard.stopped);
});
