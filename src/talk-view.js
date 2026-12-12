// Turns a parsed OpenUI element tree into a light virtual tree of pixel art widgets. Pure, so it runs in
// the talk panel (as window.TalkView) and in the tests (as a CommonJS module).
// A vnode is { tag, cls, text, kids, key, attrs, ev }; ev is what a click does, handled by talk.js.
(function (root) {
  const str = (v) =>
    v == null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
  const arr = (v) => (Array.isArray(v) ? v : []);
  const h = (tag, cls, kids, extra) => ({ tag, cls: cls || '', kids: (kids || []).filter(Boolean), ...extra });
  const t = (tag, cls, text, extra) => ({ tag, cls: cls || '', text: str(text), kids: [], ...extra });

  // a literal from the action AST: { k: 'Str', v } and friends
  const HATS = ['party', 'crown', 'santa', 'wizard', 'bow', 'flower', 'none'];
  // DrawHat palette (the pet draws the same colors)
  const PIXEL = {
    W: '#ffffff',
    K: '#1e161e',
    R: '#e03131',
    O: '#f08c28',
    Y: '#ffd23f',
    G: '#40c057',
    L: '#74c0fc',
    B: '#3b5bdb',
    P: '#ff7eb6',
    N: '#8b5a2b',
  };
  const lit = (n) => (n && typeof n === 'object' && 'v' in n ? n.v : undefined);

  // Button actions arrive as AST: @ToAssistant("..."), @OpenUrl("..."), @PetDo("..."), or Action([...steps])
  function actionSteps(ast, label) {
    const steps = [];
    const walk = (n) => {
      if (!n || n.k !== 'Comp') return;
      const p = n.mappedProps || {};
      const arg = (name, i) => lit(p[name]) ?? lit(n.args?.[i]);
      if (n.name === 'Action') for (const a of n.args || []) for (const el of a.els || []) walk(el);
      else if (n.name === 'ToAssistant') steps.push({ type: 'ask', message: str(arg('message', 0)) || label });
      else if (n.name === 'OpenUrl') {
        const url = str(arg('url', 0));
        if (/^https?:\/\//i.test(url)) steps.push({ type: 'url', url });
      } else if (n.name === 'PetDo') steps.push({ type: 'pet', move: str(arg('move', 0)) });
    };
    walk(ast);
    // the spec: a button with no action sends its label to the assistant
    if (!ast && label) steps.push({ type: 'ask', message: label });
    return steps;
  }

  const fmt = (secs) => {
    const s = Math.max(0, Math.ceil(secs));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  // state(key, init) returns the widget's saved state, so timers and ticks survive re-renders while streaming
  function view(node, state, path) {
    if (!node || node.type !== 'element') return null;
    const p = node.props || {};
    const key = node.componentId || path || 'root';
    const kids = (list) => arr(list).map((c, i) => view(c, state, `${key}.${i}`));
    const base = (cls) => `${cls}${node.partial ? ' partial' : ''}`;
    const extra = { key };

    switch (node.typeName) {
      case 'Stack':
        return h('div', base('stack'), kids(p.children), extra);
      case 'Row':
        return h('div', base('row'), kids(p.children), extra);
      case 'Card':
        return h(
          'section',
          base(`card tone-${str(p.tone) || 'plain'}`),
          [p.title ? t('div', 'card-title', p.title) : null, ...kids(p.children)],
          extra,
        );
      case 'Pet':
        return h(
          'div',
          base(`petline mood-${str(p.mood) || 'happy'}`),
          [t('span', 'paw', ''), t('span', 'petline-text', str(p.text).toLowerCase())],
          {
            ...extra,
            fx: { kind: 'line', text: str(p.text), mood: str(p.mood) || 'happy', done: !node.partial },
          },
        );
      case 'Sticky': {
        const color = ['yellow', 'pink', 'blue', 'green'].includes(p.color) ? p.color : 'yellow';
        return h(
          'div',
          base(`sticky-preview note-${color}`),
          [t('div', 'sticky-text', p.text), t('div', 'sticky-tag', 'pinned to your desktop')],
          {
            ...extra,
            fx: { kind: 'sticky', text: str(p.text), color, done: !node.partial },
          },
        );
      }
      case 'Wear': {
        const item = str(p.item);
        if (item && !HATS.includes(item)) return null; // a hat we can't draw (or one still being typed)
        const off = item === 'none' || !item;
        return h(
          'div',
          base('wear'),
          [
            t('span', `wear-icon hat-${off ? 'none' : item}`, ''),
            t('span', 'wear-text', off ? 'hat off' : `wearing a ${item} hat`),
            off ? null : t('button', 'btn secondary', 'take it off', { ev: { kind: 'wear', item: 'none' } }),
          ],
          { ...extra, fx: { kind: 'wear', item: off ? 'none' : item, done: !node.partial } },
        );
      }
      case 'DrawHat': {
        // a pixel grid; it fills in row by row as the model streams it, and the pet wears it live
        const rows = arr(p.rows)
          .map(str)
          .slice(0, 10)
          .map((r) => r.slice(0, 12));
        const cols = Math.max(1, ...rows.map((r) => r.length));
        return h(
          'div',
          base('drawhat'),
          [
            h(
              'div',
              'pixels',
              rows.flatMap((r, y) =>
                [...r.padEnd(cols, '.')].map((ch, x) =>
                  t('i', '', '', { key: `${key}.${y}.${x}`, attrs: { style: `background:${PIXEL[ch] || 'transparent'}` } }),
                ),
              ),
              { attrs: { style: `grid-template-columns:repeat(${cols},8px)` } },
            ),
            t('span', 'wear-text', p.name ? `wearing: ${str(p.name)}` : 'a hat, drawn just for me'),
          ],
          { ...extra, fx: { kind: 'drawhat', rows, done: !node.partial, live: true } },
        );
      }
      case 'Guard': {
        const apps = arr(p.apps).map(str).filter(Boolean).slice(0, 8);
        const minutes = Math.min(120, Math.max(1, Number(p.minutes) || 25));
        const s = state(key, { id: null, stopped: false, waiting: true });
        let status = 'starts with the timer';
        if (s.stopped) status = 'guard off';
        else if (s.id) status = 'on guard';
        else if (s.timerKey && !s.starting) status = 'guard off until resume';
        return h(
          'div',
          base(`guard${s.stopped ? ' cancelled' : ''}`),
          [
            t('span', 'eye', ''),
            h('div', 'reminder-body', [
              t('div', 'reminder-when', status),
              t('div', '', apps.length ? `no ${apps.join(', ')}` : 'no distractions'),
            ]),
            s.stopped ? null : t('button', 'btn secondary', 'off', { ev: { kind: 'stop-guard', key } }),
          ],
          { ...extra, fx: { kind: 'guard', apps, minutes, warning: str(p.warning), done: !node.partial } },
        );
      }
      case 'Reminder': {
        const minutes = Math.min(1440, Math.max(0.1, Number(p.minutes) || 0));
        const s = state(key, { id: null, cancelled: false });
        const when =
          minutes < 1
            ? `${Math.round(minutes * 60)} sec`
            : minutes < 120
              ? `${Math.round(minutes)} min`
              : `${+(minutes / 60).toFixed(1)} h`;
        return h(
          'div',
          base(`reminder${s.cancelled ? ' cancelled' : ''}`),
          [
            t('span', 'bell', ''),
            h('div', 'reminder-body', [
              t('div', 'reminder-when', s.cancelled ? 'cancelled' : `in ${when}`),
              t('div', '', p.text),
            ]),
            s.cancelled ? null : t('button', 'btn secondary', 'cancel', { ev: { kind: 'cancel-reminder', key } }),
          ],
          { ...extra, fx: { kind: 'reminder', minutes, text: str(p.text), done: !node.partial } },
        );
      }
      case 'Text':
        return t('p', base(`text size-${str(p.size) || 'normal'}`), p.text, extra);
      case 'List':
        return h(
          p.ordered ? 'ol' : 'ul',
          base('list'),
          arr(p.items).map((it, i) => t('li', '', it, { key: `${key}.${i}` })),
          extra,
        );
      case 'Checklist': {
        const items = arr(p.items).map(str);
        const s = state(key, { done: [] });
        const all = items.length > 0 && items.every((_, i) => s.done[i]);
        return h(
          'div',
          base(`checklist${all ? ' all-done' : ''}`),
          [
            p.title ? t('div', 'sub-title', p.title) : null,
            ...items.map((it, i) =>
              h(
                'button',
                `check-item${s.done[i] ? ' done' : ''}`,
                [t('span', 'box', s.done[i] ? 'x' : ''), t('span', 'label', it)],
                {
                  key: `${key}.${i}`,
                  ev: { kind: 'check', key, i, count: items.length, complete: !node.partial },
                },
              ),
            ),
          ],
          extra,
        );
      }
      case 'Stat':
        return h(
          'div',
          base('stat'),
          [t('div', 'stat-value', p.value), t('div', 'stat-label', p.label), p.hint ? t('div', 'stat-hint', p.hint) : null],
          extra,
        );
      case 'Progress': {
        const pct = Math.min(100, Math.max(0, Number(p.percent) || 0));
        return h(
          'div',
          base('progress'),
          [
            h('div', 'progress-head', [t('span', '', p.label), t('span', '', `${Math.round(pct)}%`)]),
            h('div', 'bar', [t('div', 'fill', '', { attrs: { style: `width:${pct}%` } })]),
          ],
          extra,
        );
      }
      case 'Table': {
        const cols = arr(p.columns).map(str);
        return h(
          'table',
          base('table'),
          [
            h('thead', '', [
              h(
                'tr',
                '',
                cols.map((c) => t('th', '', c)),
              ),
            ]),
            h(
              'tbody',
              '',
              arr(p.rows).map((r) =>
                h(
                  'tr',
                  '',
                  arr(r).map((c) => t('td', '', c)),
                ),
              ),
            ),
          ],
          extra,
        );
      }
      case 'Timer': {
        const minutes = Math.min(180, Math.max(0.1, Number(p.minutes) || 5));
        const s = state(key, { total: minutes * 60, left: minutes * 60, running: false });
        s.label = str(p.label);
        // the model can still be typing the number; follow it until the timer is started
        if (!s.running && s.left === s.total && s.total !== minutes * 60) s.total = s.left = minutes * 60;
        const done = s.left <= 0;
        return h(
          'div',
          base(`timer${s.running ? ' running' : ''}${done ? ' finished' : ''}`),
          [
            p.label ? t('div', 'sub-title', p.label) : null,
            t('div', 'timer-time', done ? 'done!' : fmt(s.left), { attrs: { 'data-timer': key } }),
            h('div', 'timer-bar', [t('div', 'fill', '', { attrs: { style: `width:${(1 - s.left / s.total) * 100}%` } })]),
            h('div', 'btns', [
              t('button', 'btn primary', done ? 'again' : s.running ? 'pause' : 'start', {
                ev: { kind: 'timer', key, op: 'toggle' },
              }),
              t('button', 'btn secondary', 'reset', { ev: { kind: 'timer', key, op: 'reset' } }),
            ]),
          ],
          extra,
        );
      }
      case 'Choice':
        return h(
          'div',
          base('choice'),
          [
            t('div', 'sub-title', p.question),
            h(
              'div',
              'choice-opts',
              arr(p.options).map((o, i) =>
                t('button', 'btn secondary', o, {
                  key: `${key}.${i}`,
                  ev: { kind: 'steps', steps: [{ type: 'ask', message: str(o) }] },
                }),
              ),
            ),
          ],
          extra,
        );
      case 'Button': {
        const steps = actionSteps(p.action, str(p.label));
        const url = steps.find((st) => st.type === 'url')?.url;
        // a link button says where it goes, so a label can't hide the address
        return t('button', base(`btn ${str(p.variant) || 'primary'}`), url ? `${str(p.label)} ↗` : p.label, {
          ...extra,
          attrs: url ? { title: url } : undefined,
          ev: { kind: 'steps', steps },
        });
      }
      case 'Buttons':
        return h('div', base('btns'), kids(p.buttons), extra);
      default:
        return null;
    }
  }

  // side effects in the tree, in order: Pet lines, sticky notes, reminders. talk.js runs each once.
  function effects(v, out = []) {
    if (!v) return out;
    if (v.fx) out.push({ key: v.key, ...v.fx });
    for (const k of v.kids || []) effects(k, out);
    return out;
  }
  const petLines = (v) => effects(v).filter((e) => e.kind === 'line');

  // Some models place Guard beside the timer card. Keep them together when it leaves
  // the panel. Never let a Guard statement alone turn on the window watcher.
  function withGuard(root) {
    const list = root?.props?.children;
    if (root?.typeName !== 'Stack' || !Array.isArray(list)) return root;
    const guard = list.find((n) => n?.typeName === 'Guard');
    if (!guard) return root;
    const target = list.find(
      (n) => n?.typeName === 'Timer' || (n?.typeName === 'Card' && arr(n.props.children).some((c) => c?.typeName === 'Timer')),
    );
    if (!target) return root;
    const card =
      target.typeName === 'Card'
        ? { ...target, props: { ...target.props, children: [...target.props.children, guard] } }
        : { type: 'element', typeName: 'Card', componentId: target.componentId + '.focus', props: { children: [target, guard] } };
    return { ...root, props: { ...root.props, children: list.filter((n) => n !== guard).map((n) => (n === target ? card : n)) } };
  }

  // Both the panel and the dropped window use the same start/pause/finish rules.
  // A guard only runs after a timer click, never on restore or a model response.
  function pauseFocus(states, bridge, key) {
    for (const s of states.values()) {
      if (s.timerKey !== key) continue;
      if (s.id) bridge.stopGuard(s.id);
      s.id = null;
      s.timerKey = null;
      s.waiting = !s.stopped;
    }
  }
  async function startFocus(states, bridge, key, fx, redraw) {
    const timer = states.get(key);
    const s = states.get(fx?.key);
    if (!timer?.running || !s || s.stopped || s.id || s.starting) return;
    const end = timer.endsAt;
    s.timerKey = key;
    s.starting = true;
    const id = await bridge.guard(fx.apps, Math.max(0.01, (end - Date.now()) / 60000), fx.warning);
    s.starting = false;
    if (!id) s.stopped = true;
    else if (s.stopped || !timer.running || timer.endsAt !== end || s.timerKey !== key || !states.has(key)) bridge.stopGuard(id);
    else {
      s.id = id;
      s.waiting = false;
    }
    redraw();
  }
  function changeTimer(states, ev, bridge, guard, redraw) {
    const s = states.get(ev.key);
    if (!s) return;
    if (ev.op === 'reset' || s.running) {
      s.left = ev.op === 'reset' ? s.total : Math.max(0, (s.endsAt - Date.now()) / 1000);
      s.running = false;
      pauseFocus(states, bridge, ev.key);
    } else {
      if (s.left <= 0) s.left = s.total;
      Object.assign(s, { running: true, endsAt: Date.now() + s.left * 1000 });
      bridge.pet({ kind: 'move', move: 'wave' });
      if (guard) startFocus(states, bridge, ev.key, guard, redraw);
    }
  }
  function guardEnded(states, { id, why }, redraw) {
    for (const s of states.values()) {
      if (s.id !== id) continue;
      s.id = null;
      // Only a failed watcher or a deliberate off click disables future rounds.
      if (why === 'fail') s.stopped = true;
      redraw();
    }
  }
  // Inline controls also get component IDs from the OpenUI parser. Carry only
  // the states under this card so a different timer in the panel stays put.
  function cardStates(node, states, result = new Map()) {
    if (node?.type !== 'element') return result;
    if (states.has(node.componentId)) result.set(node.componentId, states.get(node.componentId));
    for (const child of arr(node.props?.children)) cardStates(child, states, result);
    return result;
  }
  // Save a countdown as soon as it starts. On restart even the most recent
  // answer's timers become pins, without saving chat content or reviving a watcher.
  function panelTimers(pinned, states) {
    return [...pinned, ...[...states.values()].filter((s) => s.running)].map(({ label, endsAt, total }) => ({
      label,
      endsAt,
      total,
    }));
  }
  const api = {
    panelTimers,
    cardStates,
    guardEnded,
    view,
    actionSteps,
    effects,
    petLines,
    fmt,
    str,
    withGuard,
    changeTimer,
    pauseFocus,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TalkView = api;
})(typeof window !== 'undefined' ? window : globalThis);
