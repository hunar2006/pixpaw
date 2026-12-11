// Pixpaw Talk panel: sends the question, draws the answer as it streams (via TalkView), runs the
// widgets (timers, checklists, buttons) and tells the pet what to act out.
const $ = (id) => document.getElementById(id);
const answerEl = $('answer'),
  statusEl = $('status'),
  sourceEl = $('source'),
  askedEl = $('asked'),
  q = $('q');

let info = null,
  wantSettings = false, // opened from the home panel's "change model" before init came back
  latest = 0, // id of the answer being shown
  lastRoot = null,
  states = new Map(), // widget state by component key, for the current answer
  seen = new Set(), // keys already drawn once, so only new widgets pop in
  announced = new Set(), // Pet lines already sent to the pet
  pinned = []; // timers still running from earlier answers: { label, endsAt, total }

const setTail = (px) => document.documentElement.style.setProperty('--tail', `${px}px`);
setTail(Number(new URLSearchParams(location.search).get('tail')) || 190);
talk.on('talk-tail', setTail);
// pop in from the pet every time the panel opens
talk.on('talk-shown', (opts) => {
  if (opts?.settings) {
    if (info) showSettings(true);
    else wantSettings = true;
  }
  const b = $('bubble');
  b.classList.remove('pop');
  void b.offsetWidth; // restart the animation
  b.classList.add('pop');
  if ($('settings').hidden) q.focus();
  if (!lastRoot && !askedEl.textContent) starters();
});
talk.on('talk-asked', (text) => ask(text)); // a button on a dropped card asked something
function setPetName(name) {
  $('title').textContent = `Ask ${name}`;
  q.placeholder = `ask ${name.toLowerCase()} anything...`;
}
talk.on('talk-pet-name', setPetName);

// ---------- drawing ----------

function getState(key, init) {
  if (!states.has(key)) states.set(key, structuredClone(init));
  return states.get(key);
}

function build(v) {
  const el = document.createElement(v.tag);
  if (v.cls) el.className = v.cls;
  if (v.key && !seen.has(v.key)) {
    seen.add(v.key);
    el.classList.add('new');
  }
  if (v.text) el.textContent = v.text;
  for (const [k, val] of Object.entries(v.attrs || {})) el.setAttribute(k, val);
  if (v.tag === 'button') el.type = 'button';
  if (v.ev) el.addEventListener('click', () => onEvent(v.ev));
  if (v.key) el.dataset.key = v.key;
  for (const k of v.kids) el.appendChild(build(k));
  return el;
}

function draw() {
  const scroller = $('body');
  const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 30;
  const v = TalkView.view(lastRoot, getState);
  answerEl.replaceChildren(...(v ? [build(v)] : []));
  updateHead();
  // follow the answer as it streams, but never scroll your question off the top
  if (atBottom) scroller.scrollTop = Math.min(scroller.scrollHeight, askedEl.offsetTop - scroller.offsetTop - 4);
  runEffects(v);
}

// Each effect runs once. The pet says its line as soon as it has streamed in. Things that touch the desktop
// (hats, sticky notes, reminders) wait for the final answer, after any repair pass, so they never double up,
// and an answer can pin at most 2 notes and set at most 2 reminders.
let spoke = false,
  final = false,
  effectTimers = [];
// run an effect a moment after the answer lands; leaving the answer early (drop, new chat) runs it right away
function later(ms, fn) {
  const e = { fn };
  e.t = setTimeout(() => {
    effectTimers = effectTimers.filter((x) => x !== e);
    fn();
  }, ms);
  effectTimers.push(e);
}
function clearPendingEffects() {
  const pending = effectTimers;
  effectTimers = [];
  for (const e of pending) {
    clearTimeout(e.t);
    e.fn();
  }
}

// focus guards of the answer on screen: { fx, s }
let guards = [];
async function startGuard(g, minutes) {
  const { fx, s } = g;
  if (s.stopped || s.id || s.starting) return;
  s.starting = true;
  const id = await talk.guard(fx.apps, minutes || fx.minutes, fx.warning);
  s.starting = false;
  if (!id) {
    s.stopped = true; // no way to watch windows on this system
  } else if (s.stopped) talk.stopGuard(id);
  else {
    s.id = id;
    s.waiting = false;
  }
  draw();
}
// the timer paused, reset or finished: the guard rests until it starts again
function pauseGuards() {
  for (const { s } of guards)
    if (s.id) {
      talk.stopGuard(s.id);
      s.id = null;
      if (!s.stopped) s.waiting = true;
    }
}
function runEffects(v) {
  let notes = 0,
    reminders = 0;
  for (const fx of TalkView.effects(v)) {
    // a drawn hat goes on live, row by row, while it streams (only the pet's look changes, so no need to wait)
    if (fx.kind === 'drawhat') {
      const sig = fx.key + JSON.stringify(fx.rows);
      if (fx.rows.length && !announced.has(sig)) {
        announced.add(sig);
        talk.pet({ kind: 'drawhat', rows: fx.rows, done: fx.done && final });
      }
      continue;
    }
    if (!fx.done || announced.has(fx.key)) continue;
    if (fx.kind === 'line') {
      announced.add(fx.key);
      if (!spoke) talk.pet({ kind: 'line', text: fx.text, mood: fx.mood });
      spoke = true;
      continue;
    }
    if (!final) continue;
    announced.add(fx.key);
    if (fx.kind === 'wear') later(600, () => talk.pet({ kind: 'wear', item: fx.item }));
    else if (fx.kind === 'sticky' && ++notes <= 2) later(1500, () => talk.sticky(fx.text, fx.color));
    else if (fx.kind === 'guard') {
      const s = getState(fx.key, { id: null, stopped: false });
      const g = { fx, s };
      guards.push(g);
      // with a timer in the same answer, the guard starts and stops with it (alt tab to put on music first)
      if ([...states.values()].some((x) => x && 'total' in x)) {
        s.waiting = true;
        draw();
      } else later(1500, () => startGuard(g));
    } else if (fx.kind === 'reminder' && ++reminders <= 2) {
      const s = getState(fx.key, { id: null, cancelled: false });
      later(1500, async () => {
        if (s.cancelled) return;
        const id = await talk.remind(fx.minutes, fx.text);
        if (id && s.cancelled) talk.cancelReminder(id);
        else s.id = id;
      });
    }
  }
}

// forget everything about the answer on screen
function resetAnswer() {
  clearPendingEffects();
  pinRunningTimers();
  states = new Map();
  guards = []; // a running guard keeps watching until its own minutes are up
  seen = new Set();
  announced = new Set();
  spoke = false;
  final = false;
}

// Small hand drawn sprites for the first four asks.
const icons = {
  list: ['..kkkkk..', '.kbwwwbk.', '.kbbbbbk.', '.kwwwwwk.', '.kgwkkwk.', '.kwwwwwk.', '.kgwkkwk.', '.kwwwwwk.', '.kkkkkkk.'],
  frog: ['.kk...kk.', 'kggk.kggk', 'kwkwgwkwk', 'kgggggggk', 'kgpgggpgk', 'kgkkkkkgk', '.kgggggk.', '..kkkkk..'],
  clock: ['.kk...kk.', 'kyykkkyyk', '.kwwwwwk.', 'kwwwkwwwk', 'kwwwkkkwk', 'kwwwwwwwk', '.kwwwwwk.', '..kkkkk..', '.k.....k.'],
  gift: ['..kk.kk..', '.krkkrrk.', '..kryrk..', 'kkkkkkkkk', 'krrryrrrk', 'kkkkkkkkk', '.krryrrk.', '.krryrrk.', '.kkkkkkk.'],
  star: ['....k....', '...kyk...', '...kyk...', 'kkkyyykkk', '.kyyyyyk.', '..kyyyk..', '..kykyk..', '.kyk.kyk.', '.kk...kk.'],
};
function icon(name) {
  const colors = { k: '#1e161e', w: '#fff', b: '#74c0fc', y: '#ffd23f', r: '#e03131', g: '#66c757', p: '#ff7eb6' };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 9;
  const ctx = canvas.getContext('2d');
  icons[name].forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (colors[c]) {
        ctx.fillStyle = colors[c];
        ctx.fillRect(x, y, 1, 1);
      }
    }),
  );
  return canvas;
}
function starterList(now = new Date()) {
  return [
    ['list', 'make a tiny break checklist', 'drop it onto your desktop and let me nap on it'],
    ['frog', 'put a tiny frog on your head', 'watch me draw a hat, pixel by pixel'],
    ['clock', 'help me focus', 'start a timer and i’ll guard your focus'],
    now.getMonth() === 11 && now.getDate() <= 25
      ? ['gift', 'it’s almost christmas!', 'count down with me']
      : ['star', 'tell me a joke', 'i’ve been practicing'],
  ];
}
function updateHead() {
  const inSettings = !$('settings').hidden;
  $('drop-btn').hidden =
    inSettings || !final || !lastRoot?.props?.children?.some((c) => DROPPABLE.includes(c?.typeName) && !c.partial);
  $('src-btn').hidden = inSettings;
  $('new-btn').hidden = inSettings || (!lastRoot && !askedEl.textContent);
  const demo = info?.config.provider === 'demo';
  $('gear-btn').textContent = demo ? 'demo' : 'model';
  $('gear-btn').classList.toggle('demo', demo);
  $('gear-btn').title = demo ? 'Demo answers only: connect a real model' : 'Which model answers';
}

function starters() {
  const box = document.createElement('div');
  box.className = 'starters';
  const t = document.createElement('strong');
  t.textContent = 'try a trick';
  box.append(t);
  for (const [name, question, hint] of starterList()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'trick';
    const label = document.createElement('div');
    const detail = document.createElement('span');
    detail.textContent = hint;
    label.append(question, detail);
    b.append(icon(name), label);
    b.onclick = () => ask(question);
    box.append(b);
  }
  const hint = document.createElement('div');
  hint.className = 'intro';
  hint.textContent =
    info?.config.provider === 'demo'
      ? 'demo mode plays a few tricks offline. tap demo to connect a model.'
      : 'tap </> to see the OpenUI Lang as i draw.';
  box.append(hint);
  answerEl.replaceChildren(box);
  updateHead();
}

function thinking() {
  statusEl.className = 'thinking';
  statusEl.innerHTML = '';
  for (const ch of '...') {
    const s = document.createElement('span');
    s.textContent = ch;
    statusEl.appendChild(s);
  }
}

talk.on('talk-update', (u) => {
  if (u.id < latest) return; // an older answer that was cut off
  if (u.id > latest) {
    latest = u.id;
    resetAnswer();
  }
  if (u.thinking) return thinking();
  final = !!u.final;
  lastRoot = u.root;
  showSource(u.source, u.final || u.error ? 'done' : 'drawing');
  draw();
  if (u.error) {
    statusEl.className = 'bad';
    statusEl.textContent = u.error;
  } else if (!u.done) {
    if (!u.root) thinking();
    else statusEl.textContent = '';
  } else {
    statusEl.className = '';
    statusEl.textContent = u.root ? '' : 'hmm, I got lost. ask me another way?';
  }
  $('send').textContent = u.final || u.error ? 'ask' : 'stop';
});

// ---------- asking ----------

// up and down arrows in the box walk through what you asked before
const asked = [];
let askedAt = 0;
q.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  if (!asked.length) return;
  e.preventDefault();
  askedAt = Math.max(0, Math.min(asked.length, askedAt + (e.key === 'ArrowUp' ? -1 : 1)));
  q.value = asked[askedAt] || '';
});

function ask(text, shown, look = false) {
  if (!text) return;
  if (!shown && asked.at(-1) !== text) asked.push(text);
  if (asked.length > 30) asked.shift();
  askedAt = asked.length;
  askedEl.textContent = shown || text;
  lastRoot = null;
  answerEl.replaceChildren();
  showSource('', 'waiting');
  $('send').textContent = 'stop';
  thinking();
  updateHead();
  if (look) talk.look(text);
  else talk.ask(text);
}

$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('send').textContent === 'stop') {
    talk.stop();
    $('stream-state').textContent = 'stopped';
    $('send').textContent = 'ask';
    statusEl.textContent = '';
    return;
  }
  const text = q.value.trim();
  q.value = '';
  ask(text);
});

// ---------- widgets ----------

function onEvent(ev) {
  if (ev.kind === 'check') {
    const s = getState(ev.key, { done: [] });
    const wasAll = Array.from({ length: ev.count }, (_, i) => s.done[i]).every(Boolean);
    s.done[ev.i] = !s.done[ev.i];
    const all = Array.from({ length: ev.count }, (_, i) => s.done[i]).every(Boolean);
    if (all && !wasAll && ev.complete) talk.pet({ kind: 'checklist-done' });
    draw();
  } else if (ev.kind === 'timer') {
    const s = states.get(ev.key);
    if (!s) return;
    if (ev.op === 'reset') {
      Object.assign(s, { left: s.total, running: false });
      pauseGuards();
      talk.pet({ kind: 'clock', key: ev.key, endsAt: null });
    } else if (s.running) {
      Object.assign(s, { left: (s.endsAt - Date.now()) / 1000, running: false });
      pauseGuards();
      talk.pet({ kind: 'clock', key: ev.key, endsAt: null });
    } else {
      if (s.left <= 0) s.left = s.total;
      Object.assign(s, { running: true, endsAt: Date.now() + s.left * 1000 });
      talk.pet({ kind: 'move', move: 'wave' });
      talk.pet({ kind: 'clock', key: ev.key, endsAt: s.endsAt, label: s.label });
      // the guard watches for as long as the timer has left
      for (const g of guards) startGuard(g, Math.max(1, Math.ceil(s.left / 60)));
    }
    draw();
  } else if (ev.kind === 'wear') {
    talk.pet({ kind: 'wear', item: ev.item });
  } else if (ev.kind === 'stop-guard') {
    const s = states.get(ev.key);
    if (!s) return;
    s.stopped = true;
    s.waiting = false;
    if (s.id) talk.stopGuard(s.id);
    draw();
  } else if (ev.kind === 'cancel-reminder') {
    const s = states.get(ev.key);
    if (!s) return;
    s.cancelled = true;
    if (s.id) talk.cancelReminder(s.id);
    draw();
  } else if (ev.kind === 'steps') {
    for (const step of ev.steps.slice(0, 4)) {
      if (step.type === 'url') talk.openUrl(step.url);
      else if (step.type === 'pet') talk.pet({ kind: 'move', move: step.move });
      else if (step.type === 'ask') {
        ask(step.message);
        break; // a new question replaces this answer
      }
    }
  }
}

// a timer that is still running when you ask something else moves to a strip at the top of the panel
function pinRunningTimers() {
  for (const [key, s] of states)
    if (s.running) {
      const p = { label: s.label || 'Timer', endsAt: s.endsAt, total: s.total };
      pinned.push(p);
      talk.pet({ kind: 'clock', key, endsAt: null });
      talk.pet({ kind: 'clock', key: pinKey(p), endsAt: p.endsAt, label: p.label });
    }
  savePinned();
  drawPinned();
}
const pinKey = (p) => `pin:${p.endsAt}`;
// pinned timers come back after a restart, still counting (saved in the app's settings)
const savePinned = () => talk.savePinned(pinned);
function restorePinned(saved) {
  pinned = (Array.isArray(saved) ? saved : []).filter((p) => p.endsAt > Date.now());
  for (const p of pinned) talk.pet({ kind: 'clock', key: pinKey(p), endsAt: p.endsAt, label: p.label });
  savePinned();
  drawPinned();
}

// rebuilt only when timers come or go; the tick just updates the times, so the x buttons stay clickable
function drawPinned() {
  const box = $('pinned');
  if (box.children.length === pinned.length) {
    pinned.forEach(
      (p, i) => (box.children[i].querySelector('.pin-time').textContent = TalkView.fmt((p.endsAt - Date.now()) / 1000)),
    );
    return;
  }
  box.replaceChildren(
    ...pinned.map((p, i) => {
      const row = document.createElement('div');
      row.className = 'pin';
      const label = document.createElement('span');
      label.className = 'pin-label';
      label.textContent = p.label;
      const time = document.createElement('span');
      time.className = 'pin-time';
      time.textContent = TalkView.fmt((p.endsAt - Date.now()) / 1000);
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'icon';
      x.title = 'Stop this timer';
      x.textContent = 'x';
      x.onclick = () => {
        const [gone] = pinned.splice(i, 1);
        talk.pet({ kind: 'clock', key: pinKey(gone), endsAt: null });
        savePinned();
        box.replaceChildren(); // force a rebuild
        drawPinned();
      };
      row.append(label, time, x);
      return row;
    }),
  );
}

// timers tick here. Only the time and bar change, so a click on a nearby button is never lost to a redraw.
setInterval(() => {
  let finished = false;
  for (const [key, s] of states) {
    if (!s.running) continue;
    s.left = (s.endsAt - Date.now()) / 1000;
    if (s.left <= 0) {
      Object.assign(s, { left: 0, running: false });
      talk.pet({ kind: 'timer-done', label: s.label });
      finished = true;
      pauseGuards();
      continue;
    }
    const el = document.querySelector(`[data-timer="${CSS.escape(key)}"]`);
    if (!el) continue;
    el.textContent = TalkView.fmt(s.left);
    const fill = el.parentElement.querySelector('.timer-bar .fill');
    if (fill) fill.style.width = `${(1 - s.left / s.total) * 100}%`;
  }
  if (finished) draw();
  if (pinned.length) {
    const done = pinned.filter((p) => p.endsAt <= Date.now());
    for (const p of done) talk.pet({ kind: 'timer-done', label: p.label });
    if (done.length) {
      pinned = pinned.filter((p) => !done.includes(p));
      savePinned();
    }
    drawPinned();
  }
}, 250);

// ---------- header buttons and settings ----------

$('close-btn').onclick = () => talk.close();

// drop: every card of the answer falls out of the panel onto the desktop as a live toy (with its timer
// and ticks), and the panel closes. The cat takes it from there.
const DROPPABLE = ['Card', 'Timer', 'Checklist', 'Choice', 'Stat', 'Progress', 'Row', 'Table', 'Text', 'List'];
function keysIn(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (node.componentId) out.add(node.componentId);
  for (const v of Object.values(node.props || {})) for (const c of Array.isArray(v) ? v : [v]) keysIn(c, out);
  return out;
}
$('drop-btn').onclick = () => {
  const items = [];
  for (const node of lastRoot?.props?.children || []) {
    if (items.length === 4) break; // main accepts four; leave other running timers for pinRunningTimers()
    if (!node || !DROPPABLE.includes(node.typeName) || node.partial) continue;
    const el = node.componentId && answerEl.querySelector(`[data-key="${CSS.escape(node.componentId)}"]`);
    const r = el?.getBoundingClientRect();
    const keys = keysIn(node);
    const own = [...states].filter(([k]) => keys.has(k));
    for (const [k] of own) states.delete(k); // the toy runs these now
    items.push({
      root: node,
      states: Object.fromEntries(own),
      rect: r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null,
    });
  }
  if (!items.length) {
    statusEl.className = '';
    statusEl.textContent = 'Nothing to drop yet. Ask me something first!';
    return;
  }
  talk.drop(items);
  latest++;
  talk.reset();
  resetAnswer();
  lastRoot = null;
  $('send').textContent = 'ask';
  askedEl.textContent = '';
  showSource();
  statusEl.textContent = '';
  starters();
};
$('new-btn').onclick = () => {
  talk.reset();
  latest++; // main skips the same id, so a late update from the old answer is ignored
  resetAnswer();
  lastRoot = null;
  $('send').textContent = 'ask';
  askedEl.textContent = '';
  answerEl.replaceChildren();
  showSource();
  statusEl.textContent = '';
  starters();
  q.focus();
};
function showSource(source, state) {
  const bottom = sourceEl.scrollHeight - sourceEl.scrollTop - sourceEl.clientHeight < 24;
  sourceEl.textContent = source || '';
  $('stream-state').textContent = state || 'ready';
  if (bottom || !source) sourceEl.scrollTop = sourceEl.scrollHeight;
}
function inspect(on) {
  $('inspector').hidden = !on;
  $('src-btn').classList.toggle('on', on);
  $('src-btn').setAttribute('aria-pressed', String(on));
  talk.inspect(on);
}
$('src-btn').onclick = () => {
  inspect($('inspector').hidden);
  q.focus();
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') talk.close();
});
window.addEventListener('focus', () => {
  if ($('settings').hidden) q.focus();
});

const HINTS = {
  openui: "OpenUI's own gateway: it checks every answer against Pixpaw's components as it streams. The Gemini model is free.",
  gemini: 'Free with a Google account, no card. Create a key in Google AI Studio.',
  nebius: 'Burn the Chat makers get $50 of free credits. Create a key at tokenfactory.nebius.com.',
  openai: 'Create a key at platform.openai.com.',
  openrouter: 'Create a key at openrouter.ai. Many models, some free.',
  ollama: 'Runs on your own computer, offline. Install Ollama, then run: ollama pull qwen2.5:7b',
  custom: 'Any server with an OpenAI compatible /chat/completions endpoint.',
  demo: 'Canned answers so you can try it out. No key and no network.',
};

const KEY_URLS = {
  openui: 'https://console.thesys.dev/keys',
  gemini: 'https://aistudio.google.com/apikey',
  nebius: 'https://tokenfactory.nebius.com',
  openai: 'https://platform.openai.com/api-keys',
  openrouter: 'https://openrouter.ai/keys',
  ollama: 'https://ollama.com/download',
};

function fillSettings() {
  const p = $('provider').value,
    d = info.providers[p],
    same = p === info.config.provider;
  $('base-url').value = same ? info.config.baseUrl : d.baseUrl;
  $('model').value = same ? info.config.model : d.model;
  $('api-key').value = '';
  $('api-key').placeholder = same && info.config.hasKey ? 'saved (leave blank to keep it)' : 'paste your key';
  $('url-row').hidden = $('model-row').hidden = p === 'demo';
  $('key-row').hidden = d.noKey;
  $('hint').textContent = HINTS[p] || '';
  if (KEY_URLS[p]) {
    const a = document.createElement('button');
    a.type = 'button';
    a.className = 'linkish';
    a.textContent = p === 'ollama' ? 'get Ollama ↗' : 'get a key ↗';
    a.onclick = () => talk.openUrl(KEY_URLS[p]);
    $('hint').append(' ', a);
  }
  $('settings-status').textContent = '';
}

function showSettings(on) {
  $('settings').hidden = !on;
  $('pages').hidden = $('ask').hidden = on;
  if (on) inspect(false);
  $('gear-btn').classList.toggle('on', on);
  updateHead();
  if (on) {
    // coming from demo mode, start on the free option that judges and new users most likely want
    $('provider').value = info.config.provider === 'demo' ? 'openui' : info.config.provider;
    fillSettings();
  } else q.focus();
}

$('gear-btn').onclick = () => showSettings($('settings').hidden);
$('cancel-settings').onclick = () => showSettings(false);
$('provider').onchange = fillSettings;
$('settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = { provider: $('provider').value, baseUrl: $('base-url').value, model: $('model').value, apiKey: $('api-key').value };
  const r = await talk.saveConfig(c);
  if (!r.ok) {
    $('settings-status').className = 'hint bad';
    $('settings-status').textContent = r.error;
    return;
  }
  info = await talk.init();
  showSettings(false);
  updateHead();
  statusEl.className = '';
  statusEl.textContent = `Now answering with ${info.providers[info.config.provider].label}.`;
});

talk.init().then((i) => {
  info = i;
  setPetName(i.petName);
  restorePinned(i.pinned);
  for (const [k, v] of Object.entries(i.providers)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = v.label;
    $('provider').appendChild(o);
  }
  q.title = `Open me any time with ${i.hotkey}`;
  updateHead();
  if (!lastRoot) starters();
  if (wantSettings) {
    wantSettings = false;
    showSettings(true);
  } else q.focus();
});

// clip: whatever you copied (an email, a recipe, a syllabus, notes) becomes cards you can use
const CLIP_PREFIX =
  'Turn this text I copied into something I can use right away (a checklist, timer, table, sticky note, whatever fits best):\n\n';
$('clip-btn').onclick = async () => {
  const text = await talk.clip();
  if (!text) {
    statusEl.className = '';
    statusEl.textContent = 'Copy some text first (an email, a recipe, a to-do list), then press clip.';
    return;
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  ask(CLIP_PREFIX + text, `(your clipboard, ${words} words)`);
};

// look: the pet takes one screenshot of the screen it's on, only when you press this, and answers about it
$('look-btn').onclick = () => {
  const typed = q.value.trim();
  q.value = '';
  ask(typed || 'What am I looking at? Help me with it.', `(your screen) ${typed || 'what am I looking at?'}`, true);
};

// test: one tiny request, so you know the key and model work before you ask anything
$('test-settings').onclick = async () => {
  const out = $('settings-status');
  out.className = 'hint';
  out.textContent = 'testing...';
  const r = await talk.test({
    provider: $('provider').value,
    baseUrl: $('base-url').value,
    model: $('model').value,
    apiKey: $('api-key').value,
  });
  out.className = r.ok ? 'hint' : 'hint bad';
  out.textContent = !r.ok
    ? r.error
    : $('provider').value === 'demo'
      ? 'Demo mode needs no key. All good!'
      : `Works! First reply in ${(r.ms / 1000).toFixed(1)}s.`;
};
