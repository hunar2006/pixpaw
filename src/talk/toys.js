// Toys: answer cards dropped out of the panel onto the desktop. Each is its own little window that falls,
// bounces and slides with simple physics, keeps working (timers tick, checklists tick), can be picked up
// and thrown, and every so often the cat walks over and knocks one off the screen, like a cat does.
const { BrowserWindow, ipcMain, screen, powerMonitor } = require('electron');
const path = require('path');
const { fromWindow, petWindow, onDesktop } = require('../windows');

const GRAVITY = 2600; // px/s²
const MAX_TOYS = 6;
const toys = new Map(); // id -> toy
// Stagger the windows for the bounce, but reserve all the cards immediately.
// This also keeps a quick quit during startup from overwriting the previous desktop.
const pending = new Set();
function queue(data, wa, delay) {
  pending.add(data);
  setTimeout(() => {
    pending.delete(data);
    if (!quitting) spawn(data, wa);
  }, delay);
}
function drop(items, wa) {
  if (quitting || count() + items.length > MAX_TOYS) return false;
  items.forEach((it, i) => queue(it, wa, i * 120));
  persist();
  return true;
}
let loop = null,
  nextKnock = 0,
  knock = null, // { id, dir } while the cat walks over
  hooks = {
    act: () => {},
    petBounds: () => null,
    panelOpen: () => false,
    ask: () => {},
    platforms: () => {},
    raisePet: () => {},
    timers: () => {},
    stopGuard: () => {},
  },
  seq = 0;

// the screen a toy is over (its work area: the floor is the top of the taskbar)
const displayOf = (t) => screen.getDisplayNearestPoint({ x: Math.round(t.x + t.w / 2), y: Math.round(t.y + t.h / 2) });
const areaOf = (t) => displayOf(t).workArea;
const settled = (t) => t && t.onFloor && !t.vx && !t.vy && !t.held && !t.knocked && !t.win.isDestroyed();
const allBounds = () => {
  const ds = screen.getAllDisplays().map((d) => d.bounds);
  return {
    left: Math.min(...ds.map((b) => b.x)),
    right: Math.max(...ds.map((b) => b.x + b.width)),
    bottom: Math.max(...ds.map((b) => b.y + b.height)),
  };
};

const overlapX = (t, o) => Math.min(t.x + t.w, o.x + o.w) - Math.max(t.x, o.x);
function liftClear(t, inset) {
  // Placement/drag can start inside a stack, bypassing the one-way landing test.
  for (const o of [...toys.values()].sort((a, b) => b.y - a.y))
    if (o !== t && !o.held && !o.knocked && overlapX(t, o) > 24 && t.y + t.h > o.y + 6 && t.y < o.y + o.h - 6)
      t.y = o.y - t.h + inset;
}

function spawn({ root, states, rect }, wa) {
  const id = `toy${++seq}`;
  const w = Math.min(420, Math.max(120, Math.round(rect?.width || 300)) + 12),
    h = Math.min(700, Math.max(60, Math.round(rect?.height || 160)) + 12);
  const t = {
    id,
    busy: true,
    x: Math.round(rect?.x ?? 200),
    y: Math.round(rect?.y ?? 200),
    w,
    h,
    vx: (Math.random() - 0.5) * 120,
    vy: -80,
  };
  if (wa) {
    t.x = Math.max(wa.x, Math.min(t.x, wa.x + wa.width - w));
    t.y = Math.max(wa.y, Math.min(t.y, wa.y + wa.height - h));
  }
  // start above any card it overlaps, so it lands on top of it instead of falling through
  liftClear(t, -20);
  t.win = new BrowserWindow({
    x: t.x,
    y: t.y,
    width: w,
    height: h,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    show: false, // shown once painted: no flash, and transparent windows map cleanly everywhere
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'toy-preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  t.win.setAlwaysOnTop(true, process.platform === 'darwin' ? 'floating' : 'screen-saver');
  t.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  t.win.webContents.on('will-navigate', (e) => e.preventDefault());
  t.win.loadFile(path.join(__dirname, '..', 'toy.html'), { query: { id } });
  onDesktop(t.win, () => {
    t.win.moveTop();
    hooks.raisePet(); // the cat stays in front of its toys
  });
  t.win.on('closed', () => {
    toys.delete(id);
    hooks.timers(id, null);
    for (const s of Object.values(t.data.states || {})) if (s?.timerKey && s?.id) hooks.stopGuard(s.id);
    persist();
    startLoop(); // a stationary stack may just have lost its support
  });
  t.data = { root, states };
  toys.set(id, t);
  startLoop();
  // the first knock comes a minute after a drop; only finished cards get knocked on their own
  if (!nextKnock || nextKnock - Date.now() > 60000) nextKnock = Date.now() + 60000 + Math.random() * 15000;
  return id;
}

// ---------- saving: cards stay on the desktop across restarts ----------

const store = require('../settings');
let saveTimer = null;
function persist(now = false) {
  if (quitting && !now) return; // windows closing on quit must not erase the saved cards
  clearTimeout(saveTimer);
  const write = () => {
    store.settings.talkToys = [...toys.values()]
      .filter((t) => !t.knocked && !t.win.isDestroyed())
      .map((t) => ({ root: t.data.root, states: t.data.states, rect: { x: t.x, y: t.y, width: t.w - 12, height: t.h - 12 } }));
    store.settings.talkToys.push(...pending);
    store.save();
  };
  if (now) write();
  else saveTimer = setTimeout(write, 1000);
}

// bring back last session's cards; a timer that ran out while the app was closed just shows done
function restore() {
  const saved = Array.isArray(store.settings.talkToys) ? store.settings.talkToys.slice(0, MAX_TOYS) : [];
  saved.forEach((it, i) => {
    if (it?.root?.type !== 'element') return;
    const states = it.states && typeof it.states === 'object' ? it.states : {};
    const now = Date.now();
    for (const s of Object.values(states)) {
      if (s && s.running && s.endsAt <= now) Object.assign(s, { running: false, left: 0 });
      // Keep the link to a running timer for the badge, never the watcher itself.
      if (s && typeof s === 'object' && 'stopped' in s) {
        const timer = states[s.timerKey];
        if (!timer?.running || !(timer.endsAt > now)) s.timerKey = null;
        Object.assign(s, { id: null, starting: false, waiting: !s.stopped });
      }
    }
    const r = it.rect || {};
    const wa = screen.getDisplayNearestPoint({ x: Math.round(r.x || 0), y: Math.round(r.y || 0) }).workArea;
    queue({ root: it.root, states, rect: r }, wa, 2000 + i * 80);
  });
  // knocks wait a while after a restart; the cards were already there
  nextKnock = Date.now() + 90000;
}

function remove(id) {
  const t = toys.get(id);
  toys.delete(id);
  if (knock?.id === id) knock = null;
  if (t && !t.win.isDestroyed()) t.win.close();
}

// ---------- physics ----------

function place(t) {
  const x = Math.round(t.x),
    y = Math.round(t.y);
  const pos = `${x},${y},${t.w},${t.h}`;
  if (pos === t.lastPos) return;
  t.win.setBounds({ x, y, width: t.w, height: t.h });
  t.lastPos = pos;
}

function step(dt) {
  const order = [...toys.values()].sort((a, b) => b.y - a.y);
  const outer = order.some((t) => t.knocked) ? allBounds() : null;
  for (const t of order) t.startY = t.y;
  for (const t of order) {
    if (t.win.isDestroyed()) continue;
    if (t.held) {
      place(t);
      continue;
    }
    const wa = areaOf(t);
    const prevBottom = t.y + t.h;
    t.vy += GRAVITY * dt;
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    // the floor is the taskbar, or the top of a card it's falling onto (cards stack like blocks)
    let floor = wa.y + wa.height - t.h,
      support = null;
    for (const o of toys.values()) {
      if (o === t || o.held || o.knocked) continue;
      const top = o.y - t.h + 6;
      if (overlapX(t, o) > 24 && (prevBottom <= o.startY + 6 || t.support === o) && top < floor) {
        floor = top;
        support = o;
      }
    }
    // The ceiling and a fourth (or just tall) card can demand incompatible y positions.
    // If there is a clear column beside the pile, fall there instead of entering the support.
    if (support && floor < wa.y && !t.knocked) {
      const others = order.filter((o) => o !== t && !o.held && !o.knocked && o.y + o.h > wa.y && o.y < wa.y + wa.height);
      const slot = others
        .flatMap((o) => [o.x - t.w, o.x + o.w])
        .filter((x) => x >= wa.x && x + t.w <= wa.x + wa.width)
        .sort((a, b) => Math.abs(a - t.x) - Math.abs(b - t.x))
        .find((x) => others.every((o) => overlapX({ x, w: t.w }, o) <= 0));
      if (slot !== undefined) {
        t.x = slot;
        t.vx = 0;
        support = null;
        floor = wa.y + wa.height - t.h;
      }
    }
    t.onFloor = false;
    t.support = null;
    if (t.y >= floor && !t.knocked) {
      t.y = floor;
      if (t.vy > 260)
        t.vy = -t.vy * 0.32; // a little bounce
      else {
        t.vy = 0;
        t.onFloor = true;
        t.support = support;
        t.vx *= Math.pow(0.04, dt); // friction on the taskbar
        if (Math.abs(t.vx) < 4) t.vx = 0;
      }
    }
    if (!t.knocked) {
      // walls: the edges of the screen it's on
      if (t.x < wa.x) [t.x, t.vx] = [wa.x, Math.abs(t.vx) * 0.45];
      if (t.x > wa.x + wa.width - t.w) [t.x, t.vx] = [wa.x + wa.width - t.w, -Math.abs(t.vx) * 0.45];
      if (t.y < wa.y) [t.y, t.vy] = [wa.y, Math.abs(t.vy) * 0.3];
    } else if (t.x + t.w < outer.left - 20 || t.x > outer.right + 20 || t.y > outer.bottom + 20) {
      hooks.act({ say: 'oops!', secs: 2, anim: 'smile' });
      remove(t.id);
      continue;
    }
    place(t);
  }
  sendPlatforms();
  for (const t of toys.values()) {
    if (!t.visit || !settled(t)) continue;
    if (Date.now() < t.visit.until) visit(t, t.visit.move);
    t.visit = null;
  }
  maybeKnock();
}

// tell the pet where the cards are, so it can stand and nap on them (only when something changed)
let lastPlatforms = '';
function sendPlatforms() {
  const list = [...toys.values()].filter(settled).map((t) => ({ x: Math.round(t.x + 2), y: Math.round(t.y + 2), w: t.w - 12 }));
  const key = JSON.stringify(list);
  if (key !== lastPlatforms) {
    lastPlatforms = key;
    hooks.platforms(list);
    persist();
  }
}

let slow = false,
  quitting = false;
function startLoop() {
  if (quitting || !toys.size || (loop && !slow)) return;
  clearTimeout(loop);
  slow = false;
  let last = performance.now();
  const tick = () => {
    const now = performance.now();
    step(Math.min(0.05, (now - last) / 1000));
    last = now;
    slow = [...toys.values()].every(settled);
    loop = toys.size ? setTimeout(tick, slow ? 250 : 16) : null;
  };
  loop = setTimeout(tick, 16);
}

// ---------- the cat ----------

// every so often the cat picks a toy resting on the taskbar, walks up to it and bats it toward the nearest edge
function maybeKnock() {
  if (knock && Date.now() > knock.until) knock = null;
  if (store.settings.hidden || knock || Date.now() < nextKnock || hooks.panelOpen()) return;
  // only while you're not typing or moving the mouse, and then every 5 to 10 minutes
  if (powerMonitor.getSystemIdleTime() < 10) return;
  if (knockToy(true)) nextKnock = Date.now() + 300000 + Math.random() * 300000;
  else nextKnock = Date.now() + 30000; // nothing finished to knock: look again later
}

let tripSeq = 0;
// A deliberate visit targets this window only, even when another card landed first.
function visit(t, move) {
  const pb = hooks.petBounds();
  if (!pb || displayOf(t).id !== screen.getDisplayMatching(pb).id) {
    return hooks.act({ say: 'bring it over here!', secs: 2 });
  }
  if (move === 'knock') return knockToy(false, t);
  knock = null;
  hooks.act({ nap: 12, bed: { x: t.x + 2, y: t.y + 2, w: t.w - 12 }, say: 'save my spot!', secs: 1.5 });
}

function knockToy(random = false, targetToy = null) {
  const pb = hooks.petBounds();
  if (!pb) return false;
  const display = screen.getDisplayMatching(pb);
  const resting = [...toys.values()].filter(
    (t) => (!targetToy || t === targetToy) && settled(t) && displayOf(t).id === display.id && !(random && t.busy),
  );
  const t = resting[random ? Math.floor(Math.random() * resting.length) : 0];
  if (!t) return false;
  const wa = display.workArea;
  const dir = t.x + t.w / 2 < wa.x + wa.width / 2 ? -1 : 1; // push toward the closer edge
  // stand just beside the toy, on the far side from that edge (the pet window is wider than the cat)
  const target = dir < 0 ? t.x + t.w - pb.width * 0.25 : t.x - pb.width * 0.75;
  const goal = Math.round(Math.min(Math.max(target, wa.x), wa.x + wa.width - pb.width));
  const walkSecs = Math.max(15, Math.ceil(Math.abs(goal - pb.x) / 150) + 8);
  knock = { id: t.id, random, dir, goal, trip: ++tripSeq, until: Date.now() + walkSecs * 1000 + 500 };
  hooks.act({
    goto: goal,
    walkSecs,
    trip: knock.trip,
    face: dir,
    say: dir < 0 ? '...' : 'hehe',
    secs: 2,
  });
  return true;
}

// the pet window says it got there
function arrived(trip) {
  if (!knock || trip !== knock.trip) return;
  const { id, random, dir, goal, until } = knock;
  const t = toys.get(id),
    pb = hooks.petBounds();
  knock = null;
  // Pet movement IPC can trail its arrival by one frame (up to 7.5 DIP).
  if (
    !pb ||
    !settled(t) ||
    (random && t.busy) ||
    Date.now() > until ||
    displayOf(t).id !== screen.getDisplayMatching(pb).id ||
    Math.abs(pb.x - goal) > 16
  )
    return;
  t.knocked = true;
  t.vx = dir * (1300 + Math.random() * 400);
  t.vy = -700;
  startLoop();
  hooks.act({ say: '*bonk*', secs: 2, sound: 'pick' });
}

// ---------- wiring ----------

const owned = (e, id) => {
  const t = toys.get(id);
  return fromWindow(e, t?.win) ? t : null;
};
const fromToy = (e) => [...toys.values()].some((t) => fromWindow(e, t.win));
const coordinate = (v) => Number.isFinite(v) && Math.abs(v) < 1e6;

function init(h) {
  hooks = { ...hooks, ...h };
  // quitting: stop the physics before the windows go away
  require('electron').app.on('before-quit', () => {
    persist(true);
    quitting = true;
    clearTimeout(loop);
    loop = null;
  });
  ipcMain.handle('toy-get', (e, id) => owned(e, id)?.data || null);
  ipcMain.on('toy-size', (e, id, w, h2) => {
    const t = owned(e, id);
    if (!t || !Number.isFinite(w) || !Number.isFinite(h2)) return;
    const width = Math.round(Math.min(420, Math.max(80, w)));
    const height = Math.round(Math.min(700, Math.max(40, h2)));
    if (t.w === width && t.h === height) return;
    t.w = width;
    if (!t.held) t.y += t.h - height; // a reflow must not push the bottom through its support
    t.h = height;
    startLoop();
  });
  // picking a toy up and throwing it: velocity from the last few drag positions
  ipcMain.on('toy-grab', (e, id, sx, sy, mouse) => {
    const t = owned(e, id);
    if (!t || !coordinate(sx) || !coordinate(sy)) return;
    const nativeMouse = mouse === true && process.platform === 'win32';
    if (nativeMouse) ({ x: sx, y: sy } = screen.getCursorScreenPoint()); // desktop DIP, including mixed-scale monitors
    if (knock?.id === id) knock = null;
    t.visit = null;
    Object.assign(t, {
      held: true,
      knocked: false,
      onFloor: false,
      support: null,
      vx: 0,
      vy: 0,
      grab: { dx: sx - t.x, dy: sy - t.y, nativeMouse },
      trail: [{ x: t.x, y: t.y, at: performance.now() }],
    });
    startLoop();
  });
  ipcMain.on('toy-drag', (e, id, sx, sy) => {
    const t = owned(e, id);
    if (!t?.held || !coordinate(sx) || !coordinate(sy)) return;
    if (t.grab.nativeMouse) ({ x: sx, y: sy } = screen.getCursorScreenPoint());
    t.x = sx - t.grab.dx;
    t.y = sy - t.grab.dy;
    t.trail.push({ x: t.x, y: t.y, at: performance.now() });
    if (t.trail.length > 6) t.trail.shift();
  });
  ipcMain.on('toy-release', (e, id, cancelled) => {
    const t = owned(e, id);
    if (!t?.held) return;
    const now = performance.now();
    const a = t.trail.find((p) => now - p.at <= 100),
      b = t.trail[t.trail.length - 1];
    const secs = !cancelled && a && b ? (now - a.at) / 1000 : 0;
    t.held = false;
    t.vx = secs > 0.01 ? Math.max(-2200, Math.min(2200, (b.x - a.x) / secs)) : 0;
    t.vy = secs > 0.01 ? Math.max(-1800, Math.min(1800, (b.y - a.y) / secs)) : 0;
    // flung hard sideways: let it fly off the screen
    if (Math.abs(t.vx) > 1700) t.knocked = true;
    else liftClear(t, 6);
    hooks.raisePet();
    startLoop();
  });
  ipcMain.on('toy-visit', (e, id, move) => {
    const t = owned(e, id);
    if (!t || t.held || t.knocked || !['nap', 'knock'].includes(move)) return;
    // A click during the bounce should work as soon as the card comes to rest.
    if (settled(t)) visit(t, move);
    else t.visit = { move, until: Date.now() + 3000 };
  });
  ipcMain.on('toy-close', (e, id) => owned(e, id) && remove(id));
  // a card's timer or ticks changed: remember them (small objects only)
  ipcMain.on('toy-state', (e, id, states, busy) => {
    const t = owned(e, id);
    if (!t || !states || typeof states !== 'object') return;
    t.busy = !!busy;
    const json = JSON.stringify(states);
    if (json.length > 20000) return;
    t.data.states = JSON.parse(json);
    hooks.timers(id, t.data.states);
    persist();
  });
  ipcMain.on('toy-ask', (e, text) => fromToy(e) && typeof text === 'string' && hooks.ask(text.slice(0, 500)));
  ipcMain.on('pet-arrived', (e, trip) => fromWindow(e, petWindow()) && arrived(trip));
}

// a @PetDo("knock") button: knock one now
const knockNow = () => knockToy();
const count = () => toys.size + pending.size;

function guardEnded(id, why) {
  const ended = (s) => {
    s.id = null;
    if (why === 'fail') s.stopped = true;
  };
  for (const data of pending) {
    for (const s of Object.values(data.states || {})) {
      if (s?.id === id) ended(s);
    }
  }
  for (const t of toys.values()) {
    if (t.win.isDestroyed()) continue;
    for (const s of Object.values(t.data.states || {})) {
      if (s?.id !== id) continue;
      ended(s);
      t.win.webContents.send('guard-ended', { id, why });
    }
  }
}

module.exports = { guardEnded, init, drop, remove, knockNow, count, step, fromToy, restore };
