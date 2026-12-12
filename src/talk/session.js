// Pixpaw Talk: ask the pet something and it answers with a little interface instead of text.
// Main process side: the panel window, the model stream, the streaming OpenUI parser, and the pet's reactions.
const {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  screen,
  shell,
  Notification,
  clipboard,
  powerMonitor,
  desktopCapturer,
  systemPreferences,
} = require('electron');
const path = require('path');
const { createStreamingParser } = require('@openuidev/lang-core');
const { library, systemPrompt, HATS } = require('./library');
const { PROVIDERS, cleanOpenUI, streamChat, repairNote } = require('./llm');
const { resolveConfig } = require('./config');
const { finishAnswer } = require('./answer');
const store = require('../settings');
const { settings } = store;
const { petWindow, fromWindow, petAct } = require('../windows');
const { loadPet } = require('../pets');
const desk = require('./desk');
const toys = require('./toys');
const guard = require('./guard');

const HOTKEY = 'CommandOrControl+Shift+Space';
const PANEL_W = 380,
  PANEL_H = 540;
const schema = library.toJSONSchema();

let hotkey = null,
  panel = null,
  history = [],
  current = null,
  testing = null, // the connection test in flight, so closing or saving stops it too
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
const MOVES = ['wave', 'smile', 'play', 'cry', 'sit', 'sleep', 'knock'];
const short = (s, n = 28) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

const alive = (w) => !!w && !w.isDestroyed();

// { say, secs, anim, sound, hold } to the pet window
const act = (a) => petAct(a);

function petName() {
  try {
    return loadPet(settings.pet).manifest.name || 'Pixpaw';
  } catch {
    return 'Pixpaw';
  }
}

const petLine = (text, mood) => ({
  say: short(String(text || '').toLowerCase()),
  secs: 4,
  anim: Object.hasOwn(MOOD_ANIM, mood) ? MOOD_ANIM[mood] : 'smile',
  sound: 'smile',
});

// the first Pet(...) in a parsed tree
function findPet(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.typeName === 'Pet') return node;
  for (const v of Object.values(node.props || {}))
    for (const c of Array.isArray(v) ? v : [v]) {
      const hit = findPet(c);
      if (hit) return hit;
    }
  return null;
}

// ---------- config ----------

function config() {
  const provider = Object.hasOwn(PROVIDERS, settings.talkProvider) ? settings.talkProvider : 'demo';
  const d = PROVIDERS[provider];
  return {
    provider,
    baseUrl: settings.talkBaseUrl || d.baseUrl,
    model: settings.talkModel || d.model,
    apiKey: d.noKey ? '' : store.getSecret('talkKey'), // a saved key never goes to Ollama or the demo
  };
}

const resolveInput = (input) => resolveConfig(input, settings, () => store.getSecret('talkKey'));

function saveConfig(input) {
  const { provider, baseUrl, model, apiKey, error } = resolveInput(input);
  if (error) return { ok: false, error };
  const d = PROVIDERS[provider];
  const previous = config();
  // the key goes first: if the keychain refuses it, the old key must not end up paired with the new address
  try {
    if (apiKey && (apiKey !== previous.apiKey || !settings.talkKey)) store.setSecret('talkKey', apiKey);
  } catch {
    return { ok: false, error: "i couldn't save that key, so nothing changed. unlock your keychain and try again?" };
  }
  testing?.abort();
  if (previous.provider !== provider || previous.baseUrl !== baseUrl || previous.model !== model || previous.apiKey !== apiKey) {
    current?.abort();
    history = []; // earlier questions (including clips) belong to the previous provider
  }
  settings.talkProvider = provider;
  settings.talkBaseUrl = baseUrl === d.baseUrl ? '' : baseUrl;
  settings.talkModel = model === d.model ? '' : model;
  if (!apiKey) settings.talkKey = '';
  store.save();
  return { ok: true };
}

// ---------- the panel ----------

let petHead = 0,
  inspecting = false;
function placement() {
  const pb = petWindow().getBounds();
  const wa = screen.getDisplayMatching(pb).workArea;
  const cx = pb.x + pb.width / 2;
  const width = Math.min(inspecting ? PANEL_W + 326 : PANEL_W, wa.width - 8);
  const x = Math.round(Math.min(Math.max(cx - PANEL_W / 2, wa.x + 4), wa.x + wa.width - width - 4));
  // short screens (a 1080p laptop at 150%) get a shorter panel, so it never covers the pet
  // the panel's tail ends just above the pet's speech bubble, which sits on its head (head: px from the window top)
  const bottom = pb.y + Math.max(8, petHead - 24);
  const h = Math.round(Math.min(PANEL_H, Math.max(320, bottom - wa.y - 4)));
  const y = Math.round(Math.max(wa.y + 4, bottom - h));
  return { x, y, h, width, tail: Math.round(Math.min(Math.max(cx - x, 30), width - 30)) };
}

// the panel is built once, hidden, a moment after start, so the first open is instant
let shownAt = 0;
let panelReady = false,
  showWhenReady = false,
  pendingOpts = {};
function buildPanel() {
  if (panel && !panel.isDestroyed()) return;
  inspecting = false;
  const at = placement();
  panelReady = false;
  panel = new BrowserWindow({
    x: at.x,
    y: at.y,
    width: at.width,
    height: at.h,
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
    webPreferences: {
      preload: path.join(__dirname, '..', 'talk-preload.js'),
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  panel.setAlwaysOnTop(true, 'screen-saver');
  // the panel only ever shows its own page; links go through talk-open-url
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', (e) => e.preventDefault());
  panel.loadFile(path.join(__dirname, '..', 'talk.html'), { query: { tail: String(at.tail) } });
  panel.once('ready-to-show', () => {
    panelReady = true;
    if (showWhenReady) showPanel(pendingOpts);
  });
  // click anywhere else and the panel tucks away (an answer still streaming keeps going, and shows next time)
  panel.on('blur', () =>
    setTimeout(() => {
      if (alive(panel) && panel.isVisible() && !panel.isFocused() && Date.now() - shownAt > 600) {
        panel.hide();
        act({ hold: false });
      }
    }, 150),
  );
  panel.on('closed', () => {
    current?.abort();
    testing?.abort();
    panel = null;
    act({ hold: false });
  });
}

function showPanel(opts = {}) {
  shownAt = Date.now();
  showWhenReady = false;
  const at = placement();
  panel.setBounds({ x: at.x, y: at.y, width: at.width, height: at.h });
  panel.webContents.send('talk-tail', at.tail);
  panel.webContents.send('talk-shown', opts); // the page plays its pop-in (and opens settings if asked)
  panel.show();
  panel.focus();
  panel.webContents.focus(); // Windows: make sure typing lands in the box after a global hotkey
  setTimeout(() => alive(panel) && panel.isVisible() && !panel.isFocused() && panel.focus(), 200); // electron#2867
}

let onOpen;
function openPanel(opts = {}) {
  onOpen?.();
  buildPanel();
  pendingOpts = opts;
  if (panelReady) showPanel(opts);
  else showWhenReady = true;
  act({ hold: true, say: 'yes?', secs: 2, anim: 'wave' });
}

function closePanel() {
  showWhenReady = false;
  current?.abort();
  testing?.abort();
  act({ say: '', secs: 0 }); // clear a leftover "hmm..."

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
    panel.setBounds({ x: at.x, y: at.y, width: at.width, height: at.h }); // setBounds: setPosition drifts in size at 125%+ scaling
    panel.webContents.send('talk-tail', at.tail);
  }, 16);
}

const togglePanel = () => {
  if (panel && !panel.isDestroyed() && panel.isVisible()) return closePanel();
  // the pet just offered something ("plan the day?"): opening it now says yes
  const yes = offer && Date.now() < offer.until ? offer.text : null;
  offer = null;
  if (yes) askInPanel(yes);
  else openPanel();
};

// open the panel and ask, once its page can hear us
function askInPanel(text) {
  openPanel();
  const go = () => toPanel('talk-asked', text);
  if (panel.webContents.isLoading()) panel.webContents.once('did-finish-load', go);
  else go();
}

// look: one screenshot of the screen the pet is on, taken only when the look button is pressed, sent with
// the question to the model you picked and nowhere else, and not kept
async function look(text) {
  current?.abort();
  current = null; // so the old answer's cleanup can't wipe what the pet says next
  const cfg = config();
  if (!PROVIDERS[cfg.provider]?.vision) {
    const name = PROVIDERS[cfg.provider]?.label || cfg.provider;
    toPanel('talk-update', {
      id: ++seq,
      root: null,
      source: '',
      done: true,
      error:
        cfg.provider === 'demo'
          ? 'Looking needs a real model that can see. Tap demo up top and pick OpenUI Cloud or Gemini (both free).'
          : `${name} can't see pictures. Pick OpenUI Cloud or Gemini (both free) in the model settings to use look.`,
    });
    act({ say: "i can't see from here", secs: 3, anim: 'cry' });
    return;
  }
  // Without permission macOS still hands over a picture, but only of the wallpaper and our own windows: never send it.
  // Asking for it is what brings up the system prompt and puts Pixpaw in the list, so ask, and drop the result.
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {});
    toPanel('talk-update', {
      id: ++seq,
      root: null,
      source: '',
      done: true,
      error:
        'nothing was sent! in system settings → privacy & security → screen & system audio recording, enable pixpaw. quit and reopen me, then tap look.',
    });
    act({ say: 'may i look?', secs: 3, anim: 'wave' });
    return;
  }
  act({ say: 'let me look...', secs: 2, anim: 'sit' });
  // tuck the panel away for the shot, then bring it back
  const capture = new AbortController();
  current = capture;
  const wasOpen = alive(panel) && panel.isVisible();
  if (wasOpen) panel.hide();
  let image = null;
  try {
    await new Promise((r) => setTimeout(r, 180));
    if (current !== capture || capture.signal.aborted) return;
    const display = screen.getDisplayMatching(petWindow().getBounds());
    const k = Math.min(1, 1600 / display.size.width);
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.round(display.size.width * k), height: Math.round(display.size.height * k) },
    });
    const src =
      sources.find((x) => String(x.display_id) === String(display.id)) ||
      (screen.getAllDisplays().length === 1 && sources.length === 1 ? sources[0] : null);
    if (src && !src.thumbnail.isEmpty()) image = `data:image/jpeg;base64,${src.thumbnail.toJPEG(72).toString('base64')}`;
  } catch {
    image = null;
  }
  if (current !== capture || capture.signal.aborted || !alive(panel)) return;
  current = null;
  if (wasOpen) showPanel();
  if (!image) {
    toPanel('talk-update', {
      id: ++seq,
      root: null,
      source: '',
      done: true,
      error: "I couldn't take a screenshot of this screen.",
    });
    return;
  }
  ask(text, image, cfg); // the model that was picked when look was pressed, never a later one
}

// once a day the pet offers a starter: plan the morning, wind down at night. Only while you're at the computer,
// never over the open panel, and opening the panel in the next 25 seconds says yes.
let offer = null;
const GREETINGS = [
  { slot: 'morning', from: 6, to: 11, say: 'morning! plan the day?', text: 'plan my day' },
  { slot: 'evening', from: 21, to: 24, say: 'wind down with me?', text: 'help me wind down' },
];
function greet() {
  if (settings.talkGreet === false || settings.hidden || !alive(petWindow())) return;
  if (alive(panel) && panel.isVisible()) return;
  if (powerMonitor.getSystemIdleTime() > 20) return;
  const now = new Date(),
    day = now.toDateString();
  const g = GREETINGS.find((x) => now.getHours() >= x.from && now.getHours() < x.to);
  const done = settings.talkGreeted || {};
  if (!g || done[g.slot] === day) return;
  settings.talkGreeted = { ...done, [g.slot]: day };
  store.save();
  offer = { text: g.text, until: Date.now() + 25000 };
  act({ say: g.say, secs: 8, anim: 'wave', sound: 'wave' });
}
const toPanel = (channel, v) => panel && !panel.isDestroyed() && panel.webContents.send(channel, v);

// ---------- asking ----------

async function ask(text, image = null, cfg = config()) {
  current?.abort();
  const id = ++seq;
  const controller = new AbortController();
  current = controller;
  const messages = [
    { role: 'system', content: systemPrompt({ petName: petName(), cloud: !!PROVIDERS[cfg.provider]?.cloud }) },
    ...history.slice(-8),
    {
      role: 'user',
      content: image
        ? [
            { type: 'text', text },
            { type: 'image_url', image_url: { url: image } },
          ]
        : text,
    },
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
      let r = parser.set(source, done);
      if (done) ({ source, result: r } = finishAnswer(source, r));
      if (!done) toPanel('talk-update', { id, root: r.root, source, done });
      return r;
    };
    try {
      await streamChat({
        ...cfg,
        messages: msgs,
        signal: controller.signal,
        onText: (full) => {
          if (current !== controller || controller.signal.aborted) return; // a late chunk after stop, new or a switch
          source = cleanOpenUI(full);
          // re-parse at most every 40ms; the parser takes the whole text so far each time
          if (Date.now() - lastSent > 40) send(false);
          else if (!pending)
            pending = setTimeout(() => {
              pending = null;
              if (current === controller && !controller.signal.aborted) send(false);
            }, 40);
        },
      });
    } finally {
      clearTimeout(pending);
    }
    if (current !== controller || controller.signal.aborted) return null;
    const result = send(true);
    return { source, result };
  };

  try {
    let out = await run(messages);
    if (!out) return;
    // small models slip on the syntax: show what parsed, then ask once for a fixed version
    const note = repairNote(out.source, out.result);
    if (note && cfg.provider !== 'demo') {
      toPanel('talk-update', { id, root: out.result.root, source: out.source, checking: true });
      act({ say: 'one tiny fix...', secs: 30, anim: 'sit' });
      // The first call already saw the image. A syntax repair only needs the text.
      const fixed = await run([
        ...(image ? [messages[0], { role: 'user', content: text }] : messages),
        { role: 'assistant', content: out.source },
        { role: 'user', content: note },
      ]);
      if (!fixed) return;
      if (!repairNote(fixed.source, fixed.result)) {
        out = fixed;
        // the panel already spoke the first try's line; say the fixed one
        const pet = findPet(fixed.result.root);
        act(pet ? petLine(pet.props.text, pet.props.mood) : { say: 'fixed it!', secs: 3, anim: 'smile' });
      }
    }
    // A draft that is still broken must never create desktop notes or reminders.
    if (repairNote(out.source, out.result)) {
      toPanel('talk-update', {
        id,
        root: null,
        source: out.source,
        done: true,
        error: "i couldn't finish that card. try again?",
      });
      act({ say: 'one more try?', secs: 2, anim: 'wave' });
      return;
    }
    // final: desktop effects (hats, notes, reminders) may run now
    toPanel('talk-update', { id, root: out.result.root, meta: out.result.meta, source: out.source, done: true, final: true });
    // a screenshot is sent once; later turns only remember that there was one
    history.push(
      { role: 'user', content: image ? `${text} (with a screenshot)` : text },
      { role: 'assistant', content: out.source },
    );
    if (history.length > 8) history = history.slice(-8);
    if (!findPet(out.result.root)) act({ say: 'tada!', secs: 2.5, anim: 'smile', sound: 'smile' });
  } catch (e) {
    if (current !== controller) return;
    if (controller.signal.aborted || e.name === 'AbortError') {
      toPanel('talk-update', { id, root: null, source: '', done: true, stopped: true });
      act({ say: '', secs: 0 });
      return;
    }
    toPanel('talk-update', { id, root: null, source: '', done: true, error: friendlyError(e, cfg) });
    act({ say: 'oops...', secs: 3, anim: 'cry', sound: 'cry' });
  } finally {
    if (current === controller) current = null;
  }
}

function friendlyError(e, cfg) {
  const raw = String(e.message || e);
  const m = cfg.apiKey ? raw.split(cfg.apiKey).join('***') : raw;
  if (/401|403/.test(m)) return `The ${PROVIDERS[cfg.provider].label} key was refused. Check it in settings (the model button).`;
  if (/404/.test(m)) return `Model "${cfg.model}" wasn't found. Check the model name in settings.`;
  if (/ECONNREFUSED|fetch failed/.test(m) && cfg.provider === 'ollama')
    return 'Ollama isn\'t running. Start it with "ollama serve".';
  return m.slice(0, 300);
}

// ---------- wiring ----------

function init(options = {}) {
  onOpen = options.onOpen;
  ipcMain.on('talk-toggle', (e) => fromWindow(e, petWindow()) && togglePanel());
  ipcMain.on('talk-close', (e) => fromWindow(e, panel) && closePanel());
  ipcMain.on('talk-inspect', (e, on) => {
    if (!fromWindow(e, panel)) return;
    inspecting = on === true;
    petMoved();
  });
  ipcMain.handle('talk-init', (e) => {
    if (!fromWindow(e, panel)) return null;
    const c = config();
    return {
      providers: Object.fromEntries(
        Object.entries(PROVIDERS).map(([k, v]) => [
          k,
          { label: v.label, baseUrl: v.baseUrl, model: v.model, noKey: !!v.noKey, vision: !!v.vision },
        ]),
      ),
      config: { provider: c.provider, baseUrl: c.baseUrl, model: c.model, hasKey: !!c.apiKey },
      petName: petName(),
      pinned: settings.talkPinned || [],
      hotkey: hotkey ? hotkey.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl') : 'double click me',
    };
  });
  ipcMain.handle('talk-save-config', (e, c) => (fromWindow(e, panel) ? saveConfig(c) : { ok: false }));
  // timers pinned at the top of the panel, kept so they come back after a restart
  ipcMain.on('pet-head', (e, y) => {
    if (!fromWindow(e, petWindow()) || !Number.isFinite(y)) return;
    petHead = Math.max(0, Math.min(400, y));
    petMoved();
  });
  ipcMain.on('talk-pinned', (e, list) => {
    if (!fromWindow(e, panel) || !Array.isArray(list)) return;
    const clean = list
      .slice(0, 10)
      .filter((p) => p && Number.isFinite(p.endsAt) && Number.isFinite(p.total))
      .map((p) => ({ label: String(p.label || 'Timer').slice(0, 40), endsAt: p.endsAt, total: p.total }));
    store.settings.talkPinned = clean;
    store.save();
  });
  ipcMain.on('talk-ask', (e, text) => {
    if (!fromWindow(e, panel)) return;
    if (typeof text === 'string' && text.trim()) ask(text.trim().slice(0, 3500)); // a clip is up to 3000 plus the ask
  });
  ipcMain.on('talk-look', (e, text) => {
    if (!fromWindow(e, panel) || !panel.isVisible() || typeof text !== 'string') return;
    look(text.trim().slice(0, 500) || 'What am I looking at? Help me with it.');
  });
  ipcMain.on('talk-stop', (e) => fromWindow(e, panel) && current?.abort());
  // read the clipboard only when the clip button is pressed
  ipcMain.handle('talk-clip', async (e) => {
    if (!fromWindow(e, panel)) return '';
    act({ say: 'nom nom nom', secs: 2, anim: 'play', sound: 'pick' });
    return String((await clipboard.readText()) || '')
      .trim()
      .slice(0, 3000); // a promise in newer Electron
  });
  ipcMain.handle('talk-test', async (e, c) => {
    if (!fromWindow(e, panel)) return { ok: false };
    testing?.abort();
    const cfg = resolveInput(c);
    if (cfg.error) return { ok: false, error: cfg.error };
    if (cfg.provider === 'demo') return { ok: true, ms: 0 };
    const started = Date.now();
    const { signal } = (testing = new AbortController());
    try {
      const response = await streamChat({
        ...cfg,
        messages: PROVIDERS[cfg.provider].cloud
          ? [
              { role: 'system', content: systemPrompt({ petName: petName(), cloud: true }) },
              { role: 'user', content: 'Say hello with just one Pet in a Stack.' },
            ]
          : [{ role: 'user', content: 'Reply with ok' }],
        signal,
        timeoutMs: 20000,
        onText: () => {},
      });
      if (!response.trim()) return { ok: false, error: 'the model sent an empty reply. try again?' };
      return { ok: true, ms: Date.now() - started };
    } catch (err) {
      if (signal.aborted) return { ok: false, error: 'test stopped.' };
      return { ok: false, error: friendlyError(err, cfg) };
    }
  });
  ipcMain.on('talk-reset', (e) => {
    if (!fromWindow(e, panel)) return;
    current?.abort();
    seq++; // the panel skipped an id too, so the next answer lines up
    history = [];
  });
  ipcMain.on('talk-open-url', (e, url) => {
    if (!fromWindow(e, panel) && !toys.fromToy(e)) return;
    try {
      const u = new URL(String(url));
      if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href);
    } catch {
      /* not a URL */
    }
  });
  // what the answer asks the pet to do: a Pet line, a @PetDo button, a finished timer or checklist
  ipcMain.on('talk-pet', (e, a) => {
    if ((!fromWindow(e, panel) && !toys.fromToy(e)) || !a || typeof a !== 'object') return;
    if (a.kind === 'line') act(petLine(a.text, a.mood));
    else if (a.kind === 'move' && a.move === 'knock') {
      if (!toys.knockNow()) act({ say: 'nothing to knock!', secs: 2, anim: 'cry' });
    } else if (a.kind === 'move' && a.move === 'sleep') act({ nap: 12, say: 'nap time...', secs: 2 });
    else if (a.kind === 'move' && MOVES.includes(a.move))
      act({ anim: a.move, secs: 2.5, sound: a.move === 'cry' ? 'cry' : 'wave' });
    else if (a.kind === 'timer-done') {
      act({ say: "time's up!", secs: 12, anim: 'play', sound: 'done' });
      if (Notification.isSupported())
        new Notification({ title: petName(), body: `${String(a.label || 'Timer').slice(0, 40)} is done!` }).show();
    } else if (a.kind === 'wear' && HATS.includes(a.item)) {
      act(
        a.item === 'none'
          ? { wear: 'none', say: 'hat off!', secs: 2 }
          : { wear: a.item, anim: 'smile', say: 'how do i look?', secs: 3, sound: 'smile' },
      );
    } else if (a.kind === 'drawhat' && Array.isArray(a.rows)) {
      // only palette letters, at most 10 x 12
      const rows = a.rows.slice(0, 10).map((r) =>
        String(r)
          .slice(0, 12)
          .replace(/[^WKROYGLBPN.]/g, '.'),
      );
      act({
        wearGrid: rows,
        preview: !a.done,
        ...(a.done ? { anim: 'smile', say: 'how do i look?', secs: 3, sound: 'smile' } : {}),
      });
    } else if (a.kind === 'undo-preview') act({ restoreHat: true });
    else if (a.kind === 'clock' && typeof a.key === 'string') {
      if (Number.isFinite(a.endsAt) && a.endsAt > Date.now())
        clocks.set(a.key, { endsAt: a.endsAt, label: String(a.label || '').slice(0, 30) });
      else clocks.delete(a.key);
      showClock();
    } else if (a.kind === 'checklist-done') act({ say: 'all done! yay!', secs: 4, anim: 'play', sound: 'yay' });
  });

  desk.init({ act, petName, petBounds: () => petWindow()?.getBounds() });
  toys.init({
    act,
    platforms: (list) => alive(petWindow()) && petWindow().webContents.send('platforms', list),
    raisePet: () => {
      if (alive(petWindow()) && petWindow().isVisible()) petWindow().moveTop();
      if (alive(panel) && panel.isVisible()) panel.moveTop();
    },
    petBounds: () => (alive(petWindow()) && petWindow().isVisible() ? petWindow().getBounds() : null),
    panelOpen: () => !!(panel && !panel.isDestroyed() && panel.isVisible()),
    ask: askInPanel,
    stopGuard: (id) => guard.stop(id),
    timers(id, states) {
      const prefix = id + ':';
      for (const key of clocks.keys()) if (key.startsWith(prefix)) clocks.delete(key);
      for (const [key, s] of Object.entries(states || {})) {
        if (s?.running && Number.isFinite(s.endsAt)) clocks.set(prefix + key, { endsAt: s.endsAt, label: s.label });
      }
      showClock();
    },
  });
  ipcMain.handle('talk-drop', (e, items) => {
    if (!fromWindow(e, panel) || !panel.isVisible() || !Array.isArray(items)) return;
    const list = items.slice(0, 4).filter((it) => {
      if (it?.root?.type !== 'element') return false;
      const r = it.rect;
      return r == null || ([r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0);
    });
    if (!list.length || list.length !== items.length) return false;
    const wa = screen.getDisplayMatching(panel.getBounds()).workArea;
    const origin = panel.getContentBounds(),
      zoom = panel.webContents.getZoomFactor();
    for (const it of list) {
      const r = it.rect;
      if (r) it.rect = { x: origin.x + r.x * zoom, y: origin.y + r.y * zoom, width: r.width * zoom, height: r.height * zoom };
    }
    // lowest card first, so the ones above it land on top
    list.sort((a, b) => (b.rect?.y || 0) - (a.rect?.y || 0));
    if (!toys.drop(list, wa)) return false;
    closePanel();
    act({ say: 'wheee!', secs: 2, anim: 'play', hold: false });
    // the first drop ever: say what happens to them, so the knock reads as tidying up, not losing things
    if (!settings.talkDropTold) {
      settings.talkDropTold = true;
      store.save();
      act({ say: 'try nap here or knock!', secs: 2 });
    }
    return true;
  });
  ipcMain.on('talk-sticky', (e, text, color) => {
    if (!fromWindow(e, panel)) return;
    if (typeof text === 'string' && text.trim()) desk.addSticky(text, color);
  });
  ipcMain.handle('talk-remind', (e, minutes, text) =>
    fromWindow(e, panel) ? desk.addReminder(minutes, String(text || '')) : null,
  );
  ipcMain.on('talk-cancel-reminder', (e, id) => {
    if (fromWindow(e, panel) || toys.fromToy(e)) desk.cancelReminder(String(id));
  });
  guard.init({
    act,
    onStop: (id, why) => {
      toPanel('guard-ended', { id, why });
      toys.guardEnded(id, why);
    },
    notify: (text) =>
      Notification.isSupported() && new Notification({ title: `${petName()} caught you!`, body: text, silent: true }).show(),
  });
  ipcMain.handle('talk-guard', (e, apps, minutes, warning) => {
    if (!fromWindow(e, panel) && !toys.fromToy(e)) return null;
    return guard.start({ apps: Array.isArray(apps) ? apps.map(String) : [], minutes, warning: String(warning || '') });
  });
  ipcMain.on('talk-guard-stop', (e, id) => {
    if ((fromWindow(e, panel) || toys.fromToy(e)) && typeof id === 'string' && id) guard.stop(id);
  });

  setTimeout(buildPanel, 1500);
  toys.restore();
  setTimeout(greet, 15000);
  setInterval(greet, 60000);
  // another app may own the hotkey; fall back to Ctrl+Alt+Space and tell the panel which one works
  hotkey = [HOTKEY, 'CommandOrControl+Alt+Space'].find((k) => globalShortcut.register(k, togglePanel)) || null;
  if (!hotkey) console.warn('Pixpaw Talk: no hotkey free; double click the pet instead');
  app.on('will-quit', () => globalShortcut.unregisterAll());
}

// running timers, so the pet can show the time left with the panel closed: key -> { endsAt, label }
const clocks = new Map();
let clockTimer = null;
function showClock() {
  for (const [k, c] of clocks) if (c.endsAt <= Date.now()) clocks.delete(k);
  const next = [...clocks.values()].sort((a, b) => a.endsAt - b.endsAt)[0] || null;
  act({ countdown: next });
  clearTimeout(clockTimer);
  if (next) clockTimer = setTimeout(showClock, next.endsAt - Date.now() + 50);
}

// a different pet was picked: the panel's title and placeholder follow
const petChanged = () => alive(panel) && panel.webContents.send('talk-pet-name', petName());

module.exports = {
  init,
  togglePanel,
  openPanel,
  closePanel,
  petMoved,
  petChanged,
  saveConfig,
  config,
  hotkeyLabel: () => hotkey,
};
