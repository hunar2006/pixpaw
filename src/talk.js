// Pixpaw Talk panel: sends the question, draws the answer as it streams (via TalkView), runs the
// widgets (timers, checklists, buttons) and tells the pet what to act out.
const $ = (id) => document.getElementById(id);
const answerEl = $('answer'),
  statusEl = $('status'),
  sourceEl = $('source'),
  askedEl = $('asked'),
  q = $('q');

let info = null,
  latest = 0, // id of the answer being shown
  lastRoot = null,
  states = new Map(), // widget state by component key, for the current answer
  seen = new Set(), // keys already drawn once, so only new widgets pop in
  announced = new Set(), // Pet lines already sent to the pet
  pinned = []; // timers still running from earlier answers: { label, endsAt, total }

const setTail = (px) => document.documentElement.style.setProperty('--tail', `${px}px`);
setTail(Number(new URLSearchParams(location.search).get('tail')) || 190);
talk.on('talk-tail', setTail);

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
  for (const k of v.kids) el.appendChild(build(k));
  return el;
}

function draw() {
  const scroller = $('body');
  const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 30;
  const v = TalkView.view(lastRoot, getState);
  answerEl.replaceChildren(...(v ? [build(v)] : []));
  if (atBottom) scroller.scrollTop = scroller.scrollHeight;
  runEffects(v);
}

// Each effect runs once, when its component has fully streamed in: the pet says its line, pins a sticky
// note to the desktop, or sets a reminder. Desktop ones wait a beat so the pet's line is seen first.
let spoke = false;
function runEffects(v) {
  for (const fx of TalkView.effects(v)) {
    if (!fx.done || announced.has(fx.key)) continue;
    announced.add(fx.key);
    if (fx.kind === 'line') {
      if (!spoke) talk.pet({ kind: 'line', text: fx.text, mood: fx.mood });
      spoke = true;
    } else if (fx.kind === 'wear') setTimeout(() => talk.pet({ kind: 'wear', item: fx.item }), 600);
    else if (fx.kind === 'sticky') setTimeout(() => talk.sticky(fx.text, fx.color), 1500);
    else if (fx.kind === 'reminder') {
      const s = getState(fx.key, { id: null, cancelled: false });
      setTimeout(async () => {
        if (!s.cancelled) s.id = await talk.remind(fx.minutes, fx.text);
      }, 1500);
    }
  }
}

// before the first question: a few things to try
const STARTERS = ['Plan my day', 'Help me focus', "I'm tired", 'Tell me a joke'];
function starters() {
  const box = document.createElement('div');
  box.className = 'starters';
  const t = document.createElement('div');
  t.className = 'sub-title';
  t.textContent = 'Try asking';
  box.appendChild(t);
  const row = document.createElement('div');
  row.className = 'choice-opts';
  for (const s of STARTERS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn secondary';
    b.textContent = s;
    b.onclick = () => ask(s);
    row.appendChild(b);
  }
  box.appendChild(row);
  answerEl.replaceChildren(box);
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
    pinRunningTimers();
    states = new Map();
    seen = new Set();
    announced = new Set();
    spoke = false;
  }
  if (u.thinking) return thinking();
  lastRoot = u.root;
  sourceEl.textContent = u.source || '';
  draw();
  if (u.error) {
    statusEl.className = 'bad';
    statusEl.textContent = u.error;
  } else if (!u.done) {
    if (!u.root) thinking();
    else statusEl.textContent = '';
  } else {
    statusEl.className = '';
    statusEl.textContent = u.root ? '' : "Hmm, I couldn't make an answer for that. Try asking another way?";
  }
  $('send').textContent = u.done ? 'ask' : 'stop';
});

// ---------- asking ----------

function ask(text) {
  if (!text) return;
  askedEl.textContent = text;
  lastRoot = null;
  answerEl.replaceChildren();
  sourceEl.textContent = '';
  $('send').textContent = 'stop';
  thinking();
  talk.ask(text);
}

$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('send').textContent === 'stop') {
    talk.stop();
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
    if (all && !wasAll) talk.pet({ kind: 'checklist-done' });
    draw();
  } else if (ev.kind === 'timer') {
    const s = states.get(ev.key);
    if (!s) return;
    if (ev.op === 'reset') Object.assign(s, { left: s.total, running: false });
    else if (s.running) Object.assign(s, { left: (s.endsAt - Date.now()) / 1000, running: false });
    else {
      if (s.left <= 0) s.left = s.total;
      Object.assign(s, { running: true, endsAt: Date.now() + s.left * 1000 });
      talk.pet({ kind: 'move', move: 'wave' });
    }
    draw();
  } else if (ev.kind === 'wear') {
    talk.pet({ kind: 'wear', item: ev.item });
  } else if (ev.kind === 'cancel-reminder') {
    const s = states.get(ev.key);
    if (!s) return;
    s.cancelled = true;
    if (s.id) talk.cancelReminder(s.id);
    draw();
  } else if (ev.kind === 'steps') {
    for (const step of ev.steps) {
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
  for (const s of states.values()) if (s.running) pinned.push({ label: s.label || 'Timer', endsAt: s.endsAt, total: s.total });
  drawPinned();
}

function drawPinned() {
  const box = $('pinned');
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
        pinned.splice(i, 1);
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
    if (done.length) pinned = pinned.filter((p) => !done.includes(p));
    drawPinned();
  }
}, 250);

// ---------- header buttons and settings ----------

$('close-btn').onclick = () => talk.close();
$('new-btn').onclick = () => {
  talk.reset();
  latest++;
  pinRunningTimers();
  states = new Map();
  lastRoot = null;
  askedEl.textContent = '';
  answerEl.replaceChildren();
  sourceEl.textContent = '';
  statusEl.textContent = '';
  starters();
  q.focus();
};
$('src-btn').onclick = () => {
  sourceEl.hidden = !sourceEl.hidden;
  $('src-btn').classList.toggle('on', !sourceEl.hidden);
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') talk.close();
});
window.addEventListener('focus', () => q.focus());

const HINTS = {
  nebius: 'Burn the Chat makers get $50 of free credits. Create a key at tokenfactory.nebius.com.',
  openai: 'Create a key at platform.openai.com.',
  openrouter: 'Create a key at openrouter.ai. Many models, some free.',
  ollama: 'Runs on your own computer, offline. Install Ollama, then run: ollama pull qwen2.5:7b',
  custom: 'Any server with an OpenAI compatible /chat/completions endpoint.',
  demo: 'Canned answers so you can try it out. No key and no network.',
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
  $('settings-status').textContent = '';
}

function showSettings(on) {
  $('settings').hidden = !on;
  $('body').hidden = $('ask').hidden = on;
  $('gear-btn').classList.toggle('on', on);
  if (on) {
    $('provider').value = info.config.provider;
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
  statusEl.className = '';
  statusEl.textContent = `Now answering with ${info.providers[info.config.provider].label}.`;
});

talk.init().then((i) => {
  info = i;
  $('title').textContent = `Ask ${i.petName}`;
  for (const [k, v] of Object.entries(i.providers)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = v.label;
    $('provider').appendChild(o);
  }
  q.placeholder = `ask ${i.petName.toLowerCase()} anything... (${i.hotkey})`;
  if (i.config.provider === 'demo') statusEl.textContent = 'Demo mode: canned answers. Tap * to connect a real model.';
  if (!lastRoot) starters();
  q.focus();
});
