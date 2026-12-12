const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveConfig } = require('../src/talk/config');
const { checkAnswer } = require('../src/talk/answer');
const { pickAnswer, ANSWERS } = require('../src/talk/demo');
const { panelTimers, cardStates, withGuard, view, effects, changeTimer, pauseFocus, guardEnded } = require('../src/talk-view');

test('saved credentials only follow the exact provider and endpoint, on save and on test', () => {
  const saved = { talkProvider: 'nebius', talkBaseUrl: '' };
  const unused = () => assert.fail('read the saved key');
  assert.equal(resolveConfig({ provider: 'nebius' }, saved, () => 'kept').apiKey, 'kept');
  for (const provider of ['openui', 'custom', 'nebius']) {
    const endpoint = { provider, baseUrl: 'https://example.org/v1', model: 'test' };
    assert.match(resolveConfig(endpoint, saved, unused).error, /key/);
    assert.equal(resolveConfig({ ...endpoint, apiKey: 'fresh' }, saved, unused).apiKey, 'fresh');
  }
  for (const provider of ['demo', 'ollama'])
    assert.equal(resolveConfig({ provider, apiKey: 'discard' }, saved, unused).apiKey, '');
  for (const baseUrl of ['no endpoint', 'file:///tmp/foo', 'https://user:pass@example.org'])
    assert.ok(resolveConfig({ provider: 'nebius', baseUrl }, saved, unused).error);
});

function setup() {
  const calls = [],
    states = new Map();
  const bridge = {
    guard: async (apps, mins) => {
      calls.push({ apps, mins });
      return 'g1';
    },
    stopGuard: (id) => calls.push(id),
    pet: () => {},
  };
  const root = checkAnswer('root = Stack([pet,t,g])\npet = Pet("let us focus")\nt = Timer(5)\ng = Guard(["YouTube"], 25)').root;
  const card = withGuard(root).props.children[1];
  assert.equal(card.typeName, 'Card');
  const [fx] = effects(
    view(card, (key, init) => {
      states.set(key, init);
      return init;
    }),
  );
  const click = () => changeTimer(states, { key: 't', op: 'toggle' }, bridge, fx, () => {});
  return { calls, states, bridge, click };
}

test('a guard follows the timer onto a desktop card and never starts just from rendering', async () => {
  const { states, calls, click, bridge } = setup();
  assert.equal(calls.length, 0);
  click();
  await Promise.resolve();
  assert.ok(calls[0].mins <= 5 && calls[0].mins > 4.9);
  assert.equal(states.get('g').id, 'g1');
  pauseFocus(states, bridge, 'different');
  assert.equal(calls.length, 1);
  click();
  assert.equal(calls[1], 'g1');
  assert.equal(states.get('g').id, null);
  states.get('t').left = 15;
  click();
  await Promise.resolve();
  assert.ok(calls[2].mins <= 0.25 && calls[2].mins > 0.24);
  guardEnded(states, { id: 'g1', why: 'fail' }, () => {});
  assert.equal(states.get('g').stopped, true);
});

test('a completed or replaced guard can start again, but an explicit off stays off', async () => {
  for (const why of ['done', 'stop']) {
    const { states, click, calls, bridge } = setup();
    click();
    await Promise.resolve();
    const timer = states.get('t'),
      guard = states.get('g');
    guardEnded(states, { id: 'g1', why }, () => {});
    assert.equal(guard.id, null);
    assert.equal(guard.stopped, false);
    assert.equal(calls.length, 1);
    if (why === 'done') {
      Object.assign(timer, { running: false, left: 0 });
      pauseFocus(states, bridge, 't');
    } else click();
    click();
    await Promise.resolve();
    assert.equal(guard.id, 'g1');
    assert.equal(calls.length, 2);
    guard.stopped = true;
    guardEnded(states, { id: 'g1', why: 'stop' }, () => {});
    click();
    click();
    assert.equal(calls.length, 2);
  }
});

test('inline widgets keep ticks, guard and timer together across a desktop drop', () => {
  const card = 'Card([Timer(25),Guard(["YouTube"],25),Checklist(["read"])])';
  for (const program of [
    'root = Stack([Pet("hi"),' + card + ', Timer(2)])',
    'root = Stack([Pet("hi"), task, Timer(2)])\ntask = ' + card,
  ]) {
    const { root, note } = checkAnswer(program);
    assert.equal(note, null);
    const states = new Map();
    view(root, (key, init) => {
      states.set(key, init);
      return init;
    });
    const node = root.props.children[1];
    const [timer, guard, todo] = node.props.children.map((n) => n.componentId);
    states.get(timer).running = true;
    states.get(guard).timerKey = timer;
    states.get(todo).done[0] = true;
    const dropped = structuredClone(cardStates(node, states));
    assert.equal(dropped.size, 3);
    assert.equal(dropped.get(timer).running, true);
    assert.equal(dropped.get(guard).timerKey, timer);
    assert.equal(dropped.get(todo).done[0], true);
    view(node, (key) => {
      assert.ok(dropped.has(key));
      return dropped.get(key);
    });
  }
});

test('a restored running timer shows the guard is off until a manual resume', async () => {
  const { states, calls, click } = setup();
  const guard = { type: 'element', typeName: 'Guard', componentId: 'g', props: { apps: ['YouTube'] } };
  const badge = () => view(guard, (key) => states.get(key)).kids[1].kids[0].text;
  Object.assign(states.get('t'), { running: true, endsAt: Date.now() + 60000 });
  Object.assign(states.get('g'), { timerKey: 't', id: null, starting: false });

  assert.equal(badge(), 'guard off until resume');
  click(); // pause
  assert.equal(badge(), 'starts with the timer');
  assert.deepEqual(calls, []);
  click(); // resume
  await Promise.resolve();
  assert.equal(badge(), 'on guard');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].mins <= 1);
});

test('an active countdown survives quitting before the next question, without reviving a guard', async () => {
  const { states, click } = setup();
  const pin = { label: 'Tea', endsAt: Date.now() + 60000, total: 60 };
  const pinned = [{ ...pin, guard: { id: 'stale' } }];
  click();
  await Promise.resolve();
  const timer = states.get('t');
  assert.deepEqual(panelTimers(pinned, states), [pin, { label: timer.label, endsAt: timer.endsAt, total: timer.total }]);
  click();
  assert.deepEqual(panelTimers(pinned, states), [pin]);
  click();
  states.delete('t'); // the card now owns this countdown
  assert.deepEqual(panelTimers(pinned, states), [pin]);
});

test('a pause beats a late guard start', async () => {
  const { states, calls, click } = setup();
  click();
  click();
  await Promise.resolve();
  assert.equal(calls[1], 'g1');
  assert.equal(states.get('g').id, null);
});

test('demo starter and follow ups are lowercase and do not add surprise notes', () => {
  for (const { text } of ANSWERS) assert.ok(checkAnswer(text).petLower, text);
  const ask = (content) => checkAnswer(pickAnswer([{ role: 'user', content }]));
  assert.ok(ask('make a tiny break checklist').components.includes('Checklist'));
  assert.ok(!ask('remind me to drink water').components.includes('Sticky'));
  assert.match(ask('note: bring the blue book').source, /bring the blue book/);
});

test('demo reminders use the requested task and time, and never act on a passing mention', () => {
  const ask = (content) => checkAnswer(pickAnswer([{ role: 'user', content }]));
  for (const text of ['drink water', 'do not remind me to exercise', 'remind me in 0 minutes to go', '1 min to stretch'])
    assert.ok(!ask(text).components.includes('Reminder'));
  const choice = ask('remind me to drink water');
  assert.equal(choice.note, null);
  assert.ok(!choice.components.includes('Reminder'));
  assert.match(choice.source, /remind me in 10 min to drink water/);
  const tracked = ask("i've had 3 of my 8 glasses of water today");
  assert.equal(tracked.note, null);
  assert.match(tracked.source, /Progress\("3 of 8", 38\)/);
  assert.ok(!tracked.components.includes('Reminder'));
  for (const [text, minutes, label] of [
    ['remind me to call mom in an hour', 60, 'call mom'],
    ['remind me in 1 min to stretch', 1, 'stretch'],
    ['remind me to drink water in 30 minutes', 30, 'drink water'],
    ['remind me to read "the cat" in 2 hours', 120, 'read "the cat"'],
  ]) {
    const answer = ask(text);
    assert.equal(answer.note, null);
    assert.deepEqual(answer.root.props.children[1].props, { minutes, text: label });
  }
});

test('a plain timer in demo mode respects the minutes without adding a guard', () => {
  for (const prompt of ['start a 5 minute timer', 'set a timer for 5 minutes', '5 min timer']) {
    const answer = checkAnswer(pickAnswer([{ role: 'user', content: prompt }]));
    assert.equal(answer.note, null);
    assert.match(answer.source, /Timer\(5,/);
    assert.ok(!answer.components.includes('Guard'));
  }
});
