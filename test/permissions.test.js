// Runs the real Talk session against a fake Electron and a fake fetch: who gets the screenshot and the key,
// and what happens when macOS says no. Nothing here touches the screen, the keychain or the network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { tmpDir } = require('./helpers');

const ipc = {};
const updates = []; // what the panel was told
const acts = []; // what the pet was told
const requests = [];
let access = 'granted',
  captures = [],
  capture = null, // resolves the pending getSources
  keychain = true;

class FakeWindow extends EventEmitter {
  constructor() {
    super();
    this.visible = false;
    this.webContents = Object.assign(new EventEmitter(), {
      mainFrame: {},
      send: (channel, v) => {
        structuredClone(v); // real IPC throws on functions
        if (channel === 'talk-update') updates.push(v);
        if (channel === 'act') acts.push(v);
      },
      setWindowOpenHandler() {},
      isLoading: () => false,
      focus() {},
    });
  }
  isDestroyed = () => false;
  isVisible = () => this.visible;
  isFocused = () => true;
  getBounds = () => ({ x: 100, y: 600, width: 200, height: 230 });
  show = () => (this.visible = true);
  showInactive = this.show;
  moveTop() {}
  hide = () => (this.visible = false);
  setBounds() {}
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  setIgnoreMouseEvents() {}
  loadFile() {}
  focus() {}
}

const display = { id: 1, size: { width: 1600, height: 900 }, workArea: { x: 0, y: 0, width: 1600, height: 900 } };
const dir = tmpDir();
require.cache[require.resolve('electron')] = {
  exports: {
    app: { getPath: () => dir, on() {} },
    BrowserWindow: FakeWindow,
    ipcMain: { on: (k, fn) => (ipc[k] = fn), handle: (k, fn) => (ipc[k] = fn) },
    globalShortcut: { register: () => true },
    screen: { getDisplayMatching: () => display, getAllDisplays: () => [display] },
    shell: {},
    dialog: {},
    Notification: { isSupported: () => false },
    clipboard: {},
    powerMonitor: { getSystemIdleTime: () => 0, on() {} },
    systemPreferences: { getMediaAccessStatus: () => access },
    desktopCapturer: {
      getSources: (o) => {
        captures.push(o);
        return new Promise((resolve) => (capture = resolve));
      },
    },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => {
        if (!keychain) throw new Error('keychain locked');
        return Buffer.from(s);
      },
      decryptString: (b) => b.toString(),
    },
  },
};

const { settings } = require('../src/settings');
const windows = require('../src/windows');
const talk = require('../src/talk/session');

const pet = windows.createPetWindow();
// init's own timers (greetings, restoring cards) have no place here
const real = { setTimeout, setInterval };
Object.assign(globalThis, { setTimeout: () => 0, setInterval: () => 0 });
talk.init();
Object.assign(globalThis, real);

const panel = (() => {
  let made;
  const show = FakeWindow.prototype.loadFile;
  FakeWindow.prototype.loadFile = function () {
    made = this;
  };
  talk.openPanel();
  FakeWindow.prototype.loadFile = show;
  made.emit('ready-to-show');
  return made;
})();
const from = (w) => ({ sender: w.webContents, senderFrame: w.webContents.mainFrame });
const send = (channel, ...args) => ipc[channel](from(panel), ...args);

const until = async (ok) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), 'timed out waiting');
};
const settle = () => new Promise((r) => setTimeout(r, 30));
const shot = [{ display_id: '1', thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from('PIXELS') } }];
const IMAGE = Buffer.from('PIXELS').toString('base64');

const platform = Object.getOwnPropertyDescriptor(process, 'platform');
const onPlatform = (value) => Object.defineProperty(process, 'platform', { ...platform, value });

const openai = { provider: 'openai', apiKey: 'openai-key' };
const gemini = { provider: 'gemini', apiKey: 'gemini-key' };
let reply; // what the fake server does with a request

test.beforeEach(() => {
  onPlatform('win32');
  access = 'granted';
  keychain = true;
  reply = () => new Promise(() => {}); // hang, unless aborted
  globalThis.fetch = (url, o = {}) => {
    requests.push({ url: String(url), auth: o.headers?.Authorization, redirect: o.redirect, body: String(o.body || '') });
    return Promise.race([
      reply(),
      new Promise((_, no) => o.signal.addEventListener('abort', () => no(new DOMException('stopped', 'AbortError')))),
    ]);
  };
  assert.equal(talk.saveConfig(openai).ok, true);
  send('talk-reset');
  panel.visible = true;
  for (const list of [requests, updates, acts, captures]) list.length = 0;
  capture = null;
});
test.afterEach(() => {
  talk.closePanel();
  Object.defineProperty(process, 'platform', platform);
});

const answer = (text) => async () => Response.json({ choices: [{ message: { content: text } }] });

test('the pet cannot read private cards, model settings or keys', () => {
  assert.deepEqual(Object.keys(require('../src/settings').publicSettings()).sort(), ['roam', 'size', 'sound']);
});

test('hide all covers late windows and restores only the ones still open', () => {
  const note = new FakeWindow(),
    card = new FakeWindow();
  windows.onDesktop(note);
  windows.onDesktop(card);
  pet.emit('ready-to-show');
  note.emit('ready-to-show');
  assert.ok(pet.visible && note.visible);
  settings.hidden = true;
  windows.refreshDesktop();
  card.emit('ready-to-show');
  assert.ok(!pet.visible && !note.visible && !card.visible);
  note.emit('closed');
  settings.hidden = false;
  windows.refreshDesktop();
  assert.ok(pet.visible && card.visible && !note.visible);
  card.emit('closed');
});

test('an empty model reply fails the connection test', async () => {
  reply = answer('');
  const result = await send('talk-test', gemini);
  assert.equal(result.ok, false);
  assert.match(result.error, /empty/);
});

test('a broken repair never commits a partial answer or schedules its desktop effects', async () => {
  reply = answer('root = Stack([note, missing])\nnote = Sticky("draft")');
  send('talk-ask', 'show a note');
  await until(() => updates.some((u) => u.error));
  assert.equal(requests.length, 2);
  assert.ok(updates.some((u) => u.checking));
  assert.ok(!updates.some((u) => u.final));
});

test('a streamed hat is only saved on completion and stop can restore the previous one', () => {
  send('talk-pet', { kind: 'wear', item: 'crown' });
  send('talk-pet', { kind: 'drawhat', rows: ['.W.'], done: false });
  assert.equal(settings.hat, 'crown');
  send('talk-pet', { kind: 'undo-preview' });
  assert.deepEqual(acts.at(-1), { wear: 'crown' });
  send('talk-pet', { kind: 'drawhat', rows: ['.W.', 'GGG'], done: true });
  assert.equal(settings.hat, 'custom');
  assert.deepEqual(settings.hatGrid, ['.W.', 'GGG']);
  send('talk-pet', { kind: 'wear', item: 'none' });
});

test('opening the panel sends nothing', async () => {
  talk.openPanel();
  talk.openPanel({ settings: true });
  await settle();
  assert.deepEqual(requests, []);
});

test('look sends one screenshot to the chosen host, and later questions do not repeat it', async () => {
  reply = answer('root = Stack([p])\np = Pet("hi there", "happy")');
  send('talk-look', 'what is this');
  await until(() => capture);
  capture(shot);
  await until(() => updates.some((u) => u.final));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(requests[0].auth, 'Bearer openai-key');
  assert.equal(requests[0].redirect, 'error');
  assert.ok(requests[0].body.includes(IMAGE));

  updates.length = 0;
  send('talk-ask', 'and now?');
  await until(() => updates.some((u) => u.final));
  assert.match(requests[1].body, /what is this \(with a screenshot\)/);
  assert.ok(!requests[1].body.includes(IMAGE));

  // a new provider starts from nothing
  updates.length = 0;
  assert.equal(talk.saveConfig(gemini).ok, true);
  send('talk-ask', 'hello');
  await until(() => updates.some((u) => u.final));
  assert.equal(new URL(requests[2].url).host, 'generativelanguage.googleapis.com');
  assert.equal(requests[2].auth, 'Bearer gemini-key');
  assert.ok(!/what is this|and now/.test(requests[2].body));
});

for (const [what, interrupt] of [
  ['switching provider', () => talk.saveConfig(gemini)],
  ['closing the panel', () => talk.closePanel()],
  ['stop', () => send('talk-stop')],
])
  test(`${what} mid capture drops the screenshot`, async () => {
    send('talk-look', 'what is this');
    await until(() => capture);
    interrupt();
    capture(shot);
    await settle();
    assert.deepEqual(requests, []);
  });

test('switching provider mid answer stops it, with no repair call and no late drawing', async () => {
  let late;
  reply = () => new Promise((resolve) => (late = resolve));
  send('talk-ask', 'secret plan');
  await until(() => late);
  // a server that answers anyway, with something broken enough to ask for a repair
  const stream = new ReadableStream({
    start(c) {
      setTimeout(() => {
        c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"p = Pet("}}]}\n\n'));
        c.close();
      }, 10);
    },
  });
  late(new Response(stream, { headers: { 'content-type': 'text/event-stream' } }));
  await Promise.resolve();
  talk.saveConfig(gemini);
  await settle();
  assert.equal(requests.length, 1);
  assert.ok(!updates.some((u) => u.source));
});

test('closing or saving stops a connection test', async () => {
  for (const interrupt of [() => talk.closePanel(), () => talk.saveConfig(openai)]) {
    const result = send('talk-test', gemini);
    await until(() => requests.length);
    interrupt();
    assert.deepEqual(await result, { ok: false, error: 'test stopped.' });
    requests.length = 0;
  }
});

test('a locked keychain never pairs the old key with the new host', () => {
  keychain = false;
  assert.equal(talk.saveConfig(gemini).ok, false);
  assert.equal(settings.talkProvider, 'openai');
  assert.equal(talk.config().apiKey, 'openai-key');
  assert.equal(talk.config().baseUrl, 'https://api.openai.com/v1');
});

for (const status of ['denied', 'not-determined', 'restricted', 'unknown'])
  test(`look on a mac with screen access ${status} explains, and sends nothing`, async () => {
    onPlatform('darwin');
    access = status;
    send('talk-look', 'what is this');
    capture(shot); // macOS hands over the wallpaper anyway
    await settle();
    assert.deepEqual(requests, []);
    assert.deepEqual(captures, [{ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }]); // brings up the prompt
    assert.ok(panel.visible);
    assert.equal(updates.length, 1);
    const { error } = updates[0];
    assert.match(error, /system settings.*screen & system audio recording.*reopen/);
    assert.equal(error, error.toLowerCase());
    assert.ok(!error.includes('-'));
  });

test('look on a mac with access works as before', async () => {
  onPlatform('darwin');
  send('talk-look', 'what is this');
  await until(() => capture);
  capture(shot);
  await until(() => requests.length);
  assert.ok(requests[0].body.includes(IMAGE));
});

test('other windows and odd values are ignored', async () => {
  for (const channel of ['talk-ask', 'talk-look']) {
    ipc[channel](from(pet), 'hi');
    send(channel, { toString: 'hi' });
    send(channel, null);
  }
  assert.deepEqual(await ipc['talk-save-config'](from(pet), gemini), { ok: false });
  assert.deepEqual(await ipc['talk-test'](from(pet), gemini), { ok: false });
  for (const bad of [
    null,
    7,
    { provider: 'constructor' },
    { provider: 'gemini', apiKey: { a: 1 } },
    { ...gemini, baseUrl: 'ftp://x' },
  ])
    assert.equal((await send('talk-save-config', bad)).ok, false);
  assert.equal(settings.talkProvider, 'openai');
  await settle();
  assert.deepEqual([requests, captures], [[], []]);
  // a mood that is really an Object method must not reach the pet window
  send('talk-pet', { kind: 'line', text: 'hi', mood: 'constructor' });
  assert.equal(acts.at(-1).anim, 'smile');
});
