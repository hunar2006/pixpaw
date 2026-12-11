const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveConfig } = require('../src/talk/config');
const { checkAnswer } = require('../src/talk/answer');
const { pickAnswer, ANSWERS } = require('../src/talk/demo');
const { withGuard, view, effects, changeTimer, pauseFocus, guardEnded } = require('../src/talk-view');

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
  guardEnded(states, 'g1', () => {});
  assert.equal(states.get('g').stopped, true);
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
