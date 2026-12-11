// One answer card living on the desktop: draws it with TalkView, runs its timer and checklist,
// and turns mouse drags into pick up and throw.
const id = new URLSearchParams(location.search).get('id');
const box = document.getElementById('toy');
let root = null,
  states = new Map();

const getState = (key, init) => {
  if (!states.has(key)) states.set(key, structuredClone(init));
  return states.get(key);
};

function build(v) {
  const el = document.createElement(v.tag);
  if (v.cls) el.className = v.cls.replace(/\bpartial\b/g, '');
  if (v.text) el.textContent = v.text;
  for (const [k, val] of Object.entries(v.attrs || {})) el.setAttribute(k, val);
  if (v.tag === 'button') el.type = 'button';
  if (v.ev) el.addEventListener('click', () => onEvent(v.ev));
  for (const k of v.kids) el.appendChild(build(k));
  return el;
}

function draw() {
  const v = TalkView.view(root, getState);
  box.replaceChildren(...(v ? [build(v)] : []));
  document.getElementById('knock').classList.toggle('ready', !busy());
  const r = document.getElementById('card').getBoundingClientRect();
  toy.size(id, Math.ceil(r.width) + 4, Math.ceil(r.height) + 4);
  if (root) saveState(); // ticks and timers survive a restart
}

// a card you're still using (a timer running or paused midway, unticked items, an active guard or reminder)
// is never a random knock target
const busy = () =>
  !!box.querySelector('.check-item:not(.done)') ||
  [...states.values()].some(
    (s) => s && (s.running || (s.total && s.left > 0 && s.left < s.total) || (s.id && !s.stopped && !s.cancelled)),
  );
const saveState = () => toy.state(id, Object.fromEntries(states), busy());

function onEvent(ev) {
  if (ev.kind === 'check') {
    const s = getState(ev.key, { done: [] });
    const was = Array.from({ length: ev.count }, (_, i) => s.done[i]).every(Boolean);
    s.done[ev.i] = !s.done[ev.i];
    if (!was && Array.from({ length: ev.count }, (_, i) => s.done[i]).every(Boolean)) toy.pet({ kind: 'checklist-done' });
  } else if (ev.kind === 'timer') {
    const s = states.get(ev.key);
    if (!s) return;
    if (ev.op === 'reset') Object.assign(s, { left: s.total, running: false });
    else if (s.running) Object.assign(s, { left: (s.endsAt - Date.now()) / 1000, running: false });
    else {
      if (s.left <= 0) s.left = s.total;
      Object.assign(s, { running: true, endsAt: Date.now() + s.left * 1000 });
    }
  } else if (ev.kind === 'wear') {
    toy.pet({ kind: 'wear', item: ev.item });
  } else if (ev.kind === 'stop-guard' || ev.kind === 'cancel-reminder') {
    const s = states.get(ev.key);
    if (!s) return;
    if (ev.kind === 'stop-guard') {
      Object.assign(s, { stopped: true, waiting: false });
      if (s.id) toy.stopGuard(s.id);
    } else {
      s.cancelled = true;
      if (s.id) toy.cancelReminder(s.id);
    }
  } else if (ev.kind === 'steps') {
    for (const st of ev.steps.slice(0, 4)) {
      if (st.type === 'url') toy.openUrl(st.url);
      else if (st.type === 'pet') toy.pet({ kind: 'move', move: st.move });
      else if (st.type === 'ask') {
        toy.ask(st.message);
        break;
      }
    }
  }
  draw();
}

setInterval(() => {
  let done = false;
  for (const [key, s] of states) {
    if (!s.running) continue;
    s.left = (s.endsAt - Date.now()) / 1000;
    if (s.left <= 0) {
      Object.assign(s, { left: 0, running: false });
      toy.pet({ kind: 'timer-done', label: s.label });
      done = true;
      continue;
    }
    const el = document.querySelector(`[data-timer="${CSS.escape(key)}"]`);
    if (el) el.textContent = TalkView.fmt(s.left);
    const fill = el?.parentElement.querySelector('.timer-bar .fill');
    if (fill) fill.style.width = `${(1 - s.left / s.total) * 100}%`;
  }
  if (done) draw();
}, 250);

// drag anywhere that isn't a button to pick it up; let go mid swing to throw it
let pointer = null;
document.addEventListener('pointerdown', (e) => {
  if (pointer !== null || !e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
  document.body.classList.add('held');
  document.body.setPointerCapture(e.pointerId);
  pointer = e.pointerId;
  toy.grab(id, e.screenX, e.screenY, e.pointerType === 'mouse');
});
document.addEventListener('pointermove', (e) => e.pointerId === pointer && toy.drag(id, e.screenX, e.screenY));
function finishDrag(e) {
  if (e.pointerId !== pointer) return;
  pointer = null;
  document.body.classList.remove('held');
  toy.release(id, e.type !== 'pointerup');
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(event, finishDrag);
document.getElementById('nap').onclick = () => toy.visit(id, 'nap');
document.getElementById('knock').onclick = () => toy.visit(id, 'knock');
document.getElementById('x').onclick = () => toy.close(id);

toy.get(id).then((d) => {
  if (!d) return;
  root = d.root;
  states = new Map(Object.entries(d.states || {}));
  draw();
});
