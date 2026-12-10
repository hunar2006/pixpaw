// Pixpaw Talk: ask the pet something and it answers with a little interface instead of text.
// Main process side: the panel window, the model stream, the streaming OpenUI parser, and the pet's reactions.
const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell, Notification } = require('electron');
const path = require('path');
const { createStreamingParser } = require('@openuidev/lang-core');
const { library, systemPrompt, HATS } = require('./library');
const { PROVIDERS, cleanOpenUI, streamChat, repairNote } = require('./llm');
const store = require('../settings');
const { settings } = store;
const { petWindow } = require('../windows');
const { loadPet } = require('../pets');
const desk = require('./desk');

const HOTKEY = 'CommandOrControl+Shift+Space';
const PANEL_W = 380,
  PANEL_H = 540;
const schema = library.toJSONSchema();

let panel = null,
  history = [],
  current = null,
  seq = 0;

// ---------- the pet ----------

const MOOD_ANIM = {
  happy: 'smile',
  excited: 'play',
  sad: 'cry',
  sleepy: 'sleep',
  playful: 'play',
  proud: 'wave',
  curious: 'wave',
};
const MOVES = ['wave', 'smile', 'play', 'cry', 'sit', 'sleep'];
const short = (s, n = 28) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// { say, secs, anim, sound, hold } to the pet window
function act(a) {
  const win = petWindow();
  if (win && !win.isDestroyed()) win.webContents.send('act', a);
}

function petName() {
  try {
    return loadPet(settings.pet).manifest.name || 'Pixpaw';
  } catch {
    return 'Pixpaw';
  }
}

// ---------- config ----------

function config() {
  const provider = PROVIDERS[settings.talkProvider] ? settings.talkProvider : 'demo';
  const d = PROVIDERS[provider];
  return {
    provider,
    baseUrl: settings.talkBaseUrl || d.baseUrl,
    model: settings.talkModel || d.model,
    apiKey: store.getSecret('talkKey'),
  };
}

function saveConfig({ provider, baseUrl, model, apiKey }) {
  if (!PROVIDERS[provider]) return { ok: false, error: 'Pick a provider.' };
  const d = PROVIDERS[provider];
  const url = (baseUrl || d.baseUrl || '').trim();
  if (provider !== 'demo' && !/^https?:\/\/\S+$/i.test(url))
    return { ok: false, error: 'The base URL should start with https://' };
  if (provider !== 'demo' && !(model || d.model)) return { ok: false, error: 'Type a model name.' };
  settings.talkProvider = provider;
  settings.talkBaseUrl = url === d.baseUrl ? '' : url;
  settings.talkModel = (model || '').trim() === d.model ? '' : (model || '').trim();
  if (apiKey) store.setSecret('talkKey', apiKey.trim());
  if (!d.noKey && !store.getSecret('talkKey')) return { ok: false, error: 'Paste your API key.' };
  store.save();
  return { ok: true };
}

// ---------- the panel ----------

function placement() {
  const pb = petWindow().getBounds();
  const wa = screen.getDisplayMatching(pb).workArea;
  const cx = pb.x + pb.width / 2;
  const x = Math.round(Math.min(Math.max(cx - PANEL_W / 2, wa.x + 4), wa.x + wa.width - PANEL_W - 4));
  const y = Math.round(Math.max(wa.y + 4, pb.y - PANEL_H + 8));
  return { x, y, tail: Math.round(Math.min(Math.max(cx - x, 30), PANEL_W - 30)) };
}

function openPanel() {
  const at = placement();
  if (panel && !panel.isDestroyed()) {
    panel.setPosition(at.x, at.y);
    panel.show();
    panel.focus();
    panel.webContents.focus(); // Windows: make sure typing lands in the box after a global hotkey
    panel.webContents.send('talk-tail', at.tail);
  } else {
    panel = new BrowserWindow({
      x: at.x,
      y: at.y,
      width: PANEL_W,
      height: PANEL_H,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      show: false,
      backgroundColor: '#00000000',
      // timers keep exact time while the panel is hidden, and still finish on the dot
      webPreferences: { preload: path.join(__dirname, '..', 'talk-preload.js'), backgroundThrottling: false },
    });
    panel.setAlwaysOnTop(true, 'screen-saver');
    // the panel only ever shows its own page; links go through talk-open-url
    panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    panel.webContents.on('will-navigate', (e) => e.preventDefault());
    panel.loadFile(path.join(__dirname, '..', 'talk.html'), { query: { tail: String(at.tail) } });
    panel.once('ready-to-show', () => {
      panel.show();
      panel.focus();
      panel.webContents.focus();
    });
    panel.on('closed', () => {
      panel = null;
      act({ hold: false });
    });
  }
  act({ hold: true, say: 'yes?', secs: 2, anim: 'wave' });
}

function closePanel() {
  current?.abort();
  if (panel && !panel.isDestroyed()) panel.hide();
  act({ hold: false });
}

// the panel rides along when the pet is dragged
let follow = null;
function petMoved() {
  if (!panel || panel.isDestroyed() || !panel.isVisible() || follow) return;
  follow = setTimeout(() => {
    follow = null;
    if (!panel || panel.isDestroyed()) return;
    const at = placement();
    panel.setPosition(at.x, at.y);
    panel.webContents.send('talk-tail', at.tail);
  }, 16);
}

const togglePanel = () => (panel && !panel.isDestroyed() && panel.isVisible() ? closePanel() : openPanel());
const toPanel = (channel, v) => panel && !panel.isDestroyed() && panel.webContents.send(channel, v);

// ---------- asking ----------

async function ask(text) {
  current?.abort();
  const id = ++seq;
  const controller = new AbortController();
  current = controller;
  const cfg = config();
  const messages = [
    { role: 'system', content: systemPrompt({ petName: petName() }) },
    ...history.slice(-8),
    { role: 'user', content: text },
  ];
  act({ hold: true, say: 'hmm...', secs: 60, anim: 'sit' });
  toPanel('talk-update', { id, root: null, source: '', done: false, thinking: true });

  // one model call, drawn as it streams; resolves with the final source and parse
  const run = async (msgs) => {
    const parser = createStreamingParser(schema, 'Stack');
    let source = '',
      lastSent = 0,
      pending = null;
    const send = (done) => {
      lastSent = Date.now();
      const r = parser.set(source, done);
      toPanel('talk-update', { id, root: r.root, meta: r.meta, source, done });
      return r;
    };
    try {
      await streamChat({
        ...cfg,
        messages: msgs,
        signal: controller.signal,
        onText: (full) => {
          source = cleanOpenUI(full);
          // re-parse at most every 40ms; the parser takes the whole text so far each time
          if (Date.now() - lastSent > 40) send(false);
          else if (!pending)
            pending = setTimeout(() => {
              pending = null;
              if (current === controller) send(false);
            }, 40);
        },
      });
    } finally {
      clearTimeout(pending);
    }
    if (current !== controller) return null;
    return { source, result: send(true) };
  };

  try {
    let out = await run(messages);
    if (!out) return;
    // small models slip on the syntax: show what parsed, then ask once for a fixed version
    const note = repairNote(out.source, out.result);
    if (note && cfg.provider !== 'demo') {
      act({ say: 'oops, fixing it...', secs: 30, anim: 'sit' });
      const fixed = await run([...messages, { role: 'assistant', content: out.source }, { role: 'user', content: note }]);
      if (!fixed) return;
      if (fixed.result.root) out = fixed;
      else toPanel('talk-update', { id, root: out.result.root, meta: out.result.meta, source: out.source, done: true });
    }
    history.push({ role: 'user', content: text }, { role: 'assistant', content: out.source });
    if (!/\bPet\(/.test(out.source)) act({ say: 'ta-da!', secs: 2.5, anim: 'smile', sound: 'smile' });
  } catch (e) {
    if (e.name === 'AbortError') return;
    toPanel('talk-update', { id, root: null, source: '', done: true, error: friendlyError(e, cfg) });
    act({ say: 'oops...', secs: 3, anim: 'cry', sound: 'cry' });
  } finally {
    if (current === controller) current = null;
  }
}

function friendlyError(e, cfg) {
  const m = String(e.message || e);
  if (/401|403/.test(m)) return `The ${PROVIDERS[cfg.provider].label} key was refused. Check it in settings (the gear).`;
  if (/404/.test(m)) return `Model "${cfg.model}" wasn't found. Check the model name in settings.`;
  if (/ECONNREFUSED|fetch failed/.test(m) && cfg.provider === 'ollama')
    return 'Ollama isn\'t running. Start it with "ollama serve".';
  return m.slice(0, 300);
}

// ---------- wiring ----------

function init() {
  ipcMain.on('talk-toggle', togglePanel);
  ipcMain.on('talk-close', closePanel);
  ipcMain.handle('talk-init', () => {
    const c = config();
    return {
      providers: Object.fromEntries(
        Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, baseUrl: v.baseUrl, model: v.model, noKey: !!v.noKey }]),
      ),
      config: { provider: c.provider, baseUrl: c.baseUrl, model: c.model, hasKey: !!c.apiKey },
      petName: petName(),
      hotkey: HOTKEY.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl'),
    };
  });
  ipcMain.handle('talk-save-config', (_e, c) => saveConfig(c || {}));
  ipcMain.on('talk-ask', (_e, text) => {
    if (typeof text === 'string' && text.trim()) ask(text.trim().slice(0, 2000));
  });
  ipcMain.on('talk-stop', () => current?.abort());
  ipcMain.on('talk-reset', () => {
    current?.abort();
    history = [];
  });
  ipcMain.on('talk-open-url', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  // what the answer asks the pet to do: a Pet line, a @PetDo button, a finished timer or checklist
  ipcMain.on('talk-pet', (_e, a) => {
    if (!a || typeof a !== 'object') return;
    if (a.kind === 'line') act({ say: short(String(a.text || '')), secs: 4, anim: MOOD_ANIM[a.mood] || 'smile', sound: 'smile' });
    else if (a.kind === 'move' && MOVES.includes(a.move))
      act({ anim: a.move, secs: 2.5, sound: a.move === 'cry' ? 'cry' : 'wave' });
    else if (a.kind === 'timer-done') {
      act({ say: "time's up!", secs: 5, anim: 'play', sound: 'warn' });
      if (Notification.isSupported())
        new Notification({ title: petName(), body: `${a.label || 'Timer'} is done!`, silent: true }).show();
    } else if (a.kind === 'wear' && HATS.includes(a.item)) {
      act(
        a.item === 'none'
          ? { wear: 'none', say: 'hat off!', secs: 2 }
          : { wear: a.item, anim: 'smile', say: 'how do I look?', secs: 3, sound: 'smile' },
      );
    } else if (a.kind === 'checklist-done') act({ say: 'all done! yay!', secs: 4, anim: 'play', sound: 'smile' });
  });

  desk.init({ act, petName, petBounds: () => petWindow()?.getBounds() });
  ipcMain.on('talk-sticky', (_e, text, color) => {
    if (typeof text === 'string' && text.trim()) desk.addSticky(text, color);
  });
  ipcMain.handle('talk-remind', (_e, minutes, text) => desk.addReminder(minutes, String(text || '')));
  ipcMain.on('talk-cancel-reminder', (_e, id) => desk.cancelReminder(String(id)));

  if (!globalShortcut.register(HOTKEY, togglePanel)) console.warn(`Pixpaw Talk: couldn't register ${HOTKEY}`);
  app.on('will-quit', () => globalShortcut.unregisterAll());
}

module.exports = { init, togglePanel, openPanel, closePanel, petMoved, saveConfig, config };
