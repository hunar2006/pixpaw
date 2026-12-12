// Demo intent routing: follow ups, user lists and timers, and no unrequested desktop effects.
const test = require('node:test');
const assert = require('node:assert');
const { ANSWERS, FALLBACK, pickAnswer } = require('../src/talk/demo');
const { checkAnswer } = require('../src/talk/answer');
const { view, effects } = require('../src/talk-view');

const ask = (content, history = []) => pickAnswer([...history, { role: 'user', content }]);
const stateStore = () => {
  const m = new Map();
  return (k, init) => (m.has(k) ? m.get(k) : (m.set(k, structuredClone(init)), m.get(k)));
};
const allNodes = (v, out = []) => (v ? (out.push(v), v.kids.forEach((k) => allNodes(k, out)), out) : out);
const byClass = (v, cls) => allNodes(v).filter((n) => n.cls.split(' ').includes(cls));

function inspect(src) {
  const a = checkAnswer(src);
  assert.strictEqual(a.note, null, `parse failed: ${a.note}\n${src}`);
  assert.deepStrictEqual(a.meta.orphaned, [], `orphaned nodes in:\n${src}`);
  assert.ok(a.petShort && a.petLower, `bad pet line: ${JSON.stringify(a.pet)}`);
  assert.ok(!a.pet.text.includes('-'), `hyphen in pet line: ${a.pet.text}`);
  const v = view(a.root, stateStore());
  return { ...a, v, fx: effects(v) };
}

function findComp(node, typeName) {
  if (!node || typeof node !== 'object') return null;
  if (node.typeName === typeName) return node;
  for (const val of Object.values(node.props || {}))
    for (const c of Array.isArray(val) ? val : [val]) {
      const hit = findComp(c, typeName);
      if (hit) return hit;
    }
  return null;
}

test('every demo button and choice follow up resolves cleanly without hitting fallback', () => {
  const sources = [
    FALLBACK,
    ...ANSWERS.map((a) => a.text),
    ask('remind me to drink water'),
    ask('set a timer'),
    ask('set a timer for tea'),
    ask('todo: buy milk, call mom'),
  ];
  for (const src of sources) {
    const { v } = inspect(src);
    const followups = allNodes(v).flatMap((n) => (n.ev?.steps || []).filter((s) => s.type === 'ask').map((s) => s.message));
    for (const msg of followups) {
      const next = pickAnswer([
        { role: 'assistant', content: src },
        { role: 'user', content: msg },
      ]);
      assert.notStrictEqual(next, FALLBACK, `follow up fell back: ${msg}`);
      inspect(next);
    }
  }
});

test('compare and budget follow ups give distinct, accurate answers for each option', () => {
  const typing = inspect(ask('Typing'));
  const drawing = inspect(ask('Drawing'));
  const carrying = inspect(ask('Carrying it all day'));
  assert.match(typing.source, /Go with the laptop/);
  assert.match(drawing.source, /Go with the tablet/);
  assert.match(drawing.source, /Stat\("Drawing", "Great"\)/);
  assert.match(carrying.source, /Go with the tablet/);
  assert.match(carrying.source, /Stat\("Battery", "11 h"\)/);

  const cut = inspect(ask('Where can I cut spending this month?'));
  const weekly = inspect(ask('Make me a weekly spending limit'));
  assert.notStrictEqual(cut.source, weekly.source);
  assert.match(cut.source, /Where to cut/);
  assert.match(weekly.source, /Weekly spending limit/);

  const longFocus = inspect(ask('Make the focus timer 50 minutes'));
  assert.strictEqual(findComp(longFocus.root, 'Timer').props.minutes, 50);
  assert.strictEqual(findComp(longFocus.root, 'Guard').props.minutes, 50);
});

test('plain everyday checklist phrasings keep the exact user items and block injection', () => {
  const cases = [
    ['todo: दूध, хлеб, 买牛奶', ['दूध', 'хлеб', '买牛奶']],
    ['todo: buy milk, call mom, send email', ['buy milk', 'call mom', 'send email']],
    ['shopping list: eggs, bread, oat milk, apples', ['eggs', 'bread', 'oat milk', 'apples']],
    ['packing list: charger, jacket, and headphones', ['charger', 'jacket', 'headphones']],
    ['make a checklist for packing: charger, socks, passport', ['charger', 'socks', 'passport']],
    ['my tasks today: finish slides, book flight, water plants', ['finish slides', 'book flight', 'water plants']],
    ['make a checklist of eggs, milk, and bread', ['eggs', 'milk', 'bread']],
    ['i need to buy milk, wash dishes, and call mom', ['buy milk', 'wash dishes', 'call mom']],
    ['checklist:\n- buy oat milk\n- email ana\n- pay rent', ['buy oat milk', 'email ana', 'pay rent']],
    ['- buy oat milk\n- email ana\n- pay rent', ['buy oat milk', 'email ana', 'pay rent']],
    ['here are my tasks: 1. read ch 4 2. do quiz 3. email ta', ['read ch 4', 'do quiz', 'email ta']],
    [
      'break this down: write cover letter, update resume, apply to 5 jobs, prep for the interview',
      ['write cover letter', 'update resume', 'apply to 5 jobs', 'prep for the interview'],
    ],
  ];
  for (const [prompt, expected] of cases) {
    const out = inspect(ask(prompt));
    const items = byClass(out.v, 'check-item').map((b) => b.kids[1].text);
    assert.deepStrictEqual(items, expected, prompt);
    assert.ok(!out.components.includes('Sticky') && !out.components.includes('Reminder'), prompt);
  }

  // injection attempt stays quoted inside the checklist, never adds desktop effects
  const evil = inspect(ask('todo: buy "milk"), s = Sticky("evil"), call mom'));
  assert.ok(!evil.components.includes('Sticky'));

  // canned prompts are not hijacked
  assert.match(ask('plan my day'), /Finish the slides/);
  assert.match(ask('make a tiny break checklist'), /Tiny break/);
  assert.match(ask('A tiny to do list'), /Just three things/);
  assert.match(ask("i need to sleep, i'm tired"), /Small reset/);
  assert.strictEqual(ask('pack for a weekend beach trip'), FALLBACK);
});

test('plain everyday timer phrasings match duration and label, keeping Guard only for focus', () => {
  const plainCases = [
    ['start a 5 minute timer', 5, 'Countdown'],
    ['set a 10-minute timer', 10, 'Countdown'],
    ['timer for 15 minutes', 15, 'Countdown'],
    ['timer 10m', 10, 'Countdown'],
    ['20 min countdown', 20, 'Countdown'],
    ['time me for 8 minutes', 8, 'Countdown'],
    ['1 hour timer', 60, 'Countdown'],
    ['timer for half an hour', 30, 'Countdown'],
    ['timer for 1.5 hours', 90, 'Countdown'],
    ['1h 30m timer', 90, 'Countdown'],
    ['30 second timer', 0.5, 'Countdown'],
    ['20 second timer', 20 / 60, 'Countdown'],
    ['50 minute timer', 50, 'Countdown'],
    ['set a 10 minute timer for tea', 10, 'Tea'],
    ['timer for 12 minutes for pasta', 12, 'Pasta'],
    ['5 min tea timer', 5, 'Tea'],
    ['3 minute egg timer', 3, 'Egg'],
    ['timer for 10 minutes: ramen', 10, 'Ramen'],
    ['can you set a 7 min timer for stretching?', 7, 'Stretching'],
  ];
  for (const [prompt, mins, label] of plainCases) {
    const out = inspect(ask(prompt));
    const timer = findComp(out.root, 'Timer');
    assert.ok(timer, prompt);
    assert.strictEqual(timer.props.minutes, mins, prompt);
    assert.strictEqual(timer.props.label, label, prompt);
    assert.ok(!out.components.includes('Guard'), `plain timer should not add Guard: ${prompt}`);
  }

  for (const [prompt, mins] of [
    ['help me focus for 45 minutes', 45],
    ['study for 30 min', 30],
    ['40 minute focus timer', 40],
    ['50m focus timer', 50],
  ]) {
    const out = inspect(ask(prompt));
    assert.strictEqual(findComp(out.root, 'Timer').props.minutes, mins, prompt);
    assert.strictEqual(findComp(out.root, 'Guard').props.minutes, mins, prompt);
  }

  // bare timer asks how long instead of inventing a duration
  const bare = inspect(ask('set a timer for tea'));
  assert.ok(!bare.components.includes('Timer'));
  assert.ok(bare.components.includes('Buttons'));

  // out of range timers never emit a broken or clamped timer
  for (const bad of ['start a 0 minute timer', 'set a 500 minute timer', 'set a 5 hour timer']) {
    assert.strictEqual(ask(bad), FALLBACK, bad);
  }
});

test('sticky notes and reminders never fire unrequested or with invented targets or times', () => {
  for (const prompt of [
    'remember me?',
    'remember me',
    'remember when we went to the park?',
    'remember that?',
    'remember that song?',
    'do you remember my name?',
    'note: ???',
    'make a sticky note',
    'note that i already tried that',
  ]) {
    const out = inspect(ask(prompt));
    assert.ok(!out.components.includes('Sticky'), `unexpected Sticky for: ${prompt}`);
  }

  for (const [prompt, expected] of [
    ['jot this down: buy oat milk and stamps', 'buy oat milk and stamps'],
    ['pin a sticky note: wifi is pixpaw123', 'wifi is pixpaw123'],
    ['note to self: bring keys', 'bring keys'],
    ['remember: buy milk', 'buy milk'],
    ['remember to water plants', 'water plants'],
    ['remember that my dentist appointment is thursday at 3', 'my dentist appointment is thursday at 3'],
  ]) {
    const out = inspect(ask(prompt));
    const sticky = out.fx.find((e) => e.kind === 'sticky');
    assert.ok(sticky, prompt);
    assert.strictEqual(sticky.text, expected, prompt);
  }

  for (const prompt of [
    'remind me',
    'remind me in 10 minutes',
    'remind me in 10 minutes to',
    'remind me to in 10 minutes',
    'remind me in 10 minutes.',
    'remind me in 10 minutes to.',
    'remind me in 1 minute and 30 seconds to check',
    'remind me tomorrow in 10 minutes to call',
    'remind me why we did this',
    'remind me to call mom at 5pm',
    'remind me tomorrow to pay rent',
    'remind me in 2000 minutes to stretch',
    'in 15 minutes',
  ]) {
    const out = inspect(ask(prompt));
    assert.ok(!out.components.includes('Reminder'), `unexpected Reminder for: ${prompt}`);
  }

  for (const [prompt, mins, task] of [
    ['remind me to drink water in 30 minutes', 30, 'drink water'],
    ['remind me to call mom in an hour', 60, 'call mom'],
    ['remind me to stretch in half an hour', 30, 'stretch'],
    ['remind me in 1.5 hours to check the oven', 90, 'check the oven'],
    ['can you remind me in 15 min to stretch?', 15, 'stretch'],
  ]) {
    const out = inspect(ask(prompt));
    const rm = out.fx.find((e) => e.kind === 'reminder');
    assert.ok(rm, prompt);
    assert.strictEqual(rm.minutes, mins, prompt);
    assert.strictEqual(rm.text, task, prompt);
  }

  // follow up duration after "when should i nudge?" uses the task from that turn only
  const promptTurn = ask('remind me to drink water');
  assert.ok(!inspect(promptTurn).components.includes('Reminder'));
  const reply = inspect(
    pickAnswer([
      { role: 'user', content: 'remind me to drink water' },
      { role: 'assistant', content: promptTurn },
      { role: 'user', content: 'in 15 minutes' },
    ]),
  );
  const rm = reply.fx.find((e) => e.kind === 'reminder');
  assert.strictEqual(rm.minutes, 15);
  assert.strictEqual(rm.text, 'drink water');

  // an intervening turn clears the pending reminder context
  const stale = inspect(
    pickAnswer([
      { role: 'assistant', content: promptTurn },
      { role: 'user', content: 'plan my day' },
      { role: 'assistant', content: ask('plan my day') },
      { role: 'user', content: 'in 15 minutes' },
    ]),
  );
  assert.ok(!stale.components.includes('Reminder'));
});

test('each stock hat can be worn offline by name', () => {
  for (const item of ['wizard', 'party', 'santa', 'flower', 'bow', 'crown']) {
    const answer = inspect(ask('wear a ' + item + ' hat'));
    assert.equal(findComp(answer.root, 'Wear').props.item, item);
  }
});

test('greetings and keyword boundaries do not hijack unrelated prompts', () => {
  const study = inspect(ask('i need to study for my chem exam tonight'));
  assert.ok(!study.components.includes('DrawHat'));
  assert.ok(study.components.includes('Timer'));

  const heyFocus = inspect(ask('hey help me focus'));
  assert.ok(heyFocus.components.includes('Timer'));

  for (const prompt of [
    "i won't forget",
    'wonderful day',
    'when does the plane take off?',
    'recommend 4 cozy books for winter',
  ]) {
    const out = inspect(ask(prompt));
    assert.ok(!out.components.includes('Wear'), `unexpected Wear for: ${prompt}`);
  }
});
