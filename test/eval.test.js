// The model eval: the answer checker, one repair round like session.js, grading, and no network offline.
const test = require('node:test');
const assert = require('node:assert');
const { EXAMPLE, library } = require('../src/talk/library');
const { checkAnswer } = require('../src/talk/answer');
const { runCase, grade, summary, redact, main } = require('../scripts/eval');
const CASES = require('../scripts/eval-prompts');

const GOOD = `root = Stack([pet, t])
pet = Pet("locking in!", "proud")
t = Timer(25, "Focus")`;
const BROKEN = `root = Stack([pet, t])
pet = Pet(text="locking in!")
t = Timer("25")`;

// a fake model that answers from a list and records what it was sent
const fake = (answers) => {
  const calls = [];
  const chat = async ({ messages, onText }) => {
    calls.push(messages);
    const t = answers[Math.min(calls.length - 1, answers.length - 1)];
    onText(t);
    return t;
  };
  return { chat, calls };
};
const cfg = { provider: 'openai', baseUrl: 'https://example.invalid/v1', model: 'm', apiKey: '' };

test('checkAnswer finds the pet line, components and actions, and flags broken answers', () => {
  const a = checkAnswer('```\n' + EXAMPLE + '\n```');
  assert.strictEqual(a.note, null);
  assert.deepStrictEqual(a.pet, { text: 'ooh, a busy day!', mood: 'excited' });
  assert.ok(a.petShort && a.petLower);
  for (const name of ['Card', 'Checklist', 'Timer', 'Buttons', '@ToAssistant', '@PetDo'])
    assert.ok(a.components.includes(name), name);

  const b = checkAnswer(BROKEN);
  assert.match(b.note, /Pet takes/);
  assert.ok(b.patched);
  assert.match(b.source, /Timer\(25\)/);
  assert.strictEqual(checkAnswer('root = Stack([Timer("25")])').note, null);
  assert.strictEqual(checkAnswer('root = Stack([pet])\npet = Pet("this line is far too long for the bubble")').petShort, false);
  assert.strictEqual(checkAnswer('').pet, null);
});

test('a broken answer gets one repair request carrying the note, like the session', async () => {
  const { chat, calls } = fake([BROKEN, GOOD]);
  const r = await runCase({ id: 'f', ask: 'help me focus', want: ['Timer'] }, { chat, cfg });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[1].at(-2).role, 'assistant');
  assert.strictEqual(calls[1].at(-1).content, checkAnswer(BROKEN).note);
  assert.strictEqual(r.firstClean, false);
  assert.strictEqual(r.repair, true);
  assert.strictEqual(r.clean, true);
  assert.deepStrictEqual(r.problems, []);

  const twice = fake([BROKEN]);
  const r2 = await runCase({ id: 'g', ask: 'x' }, { chat: twice.chat, cfg });
  assert.strictEqual(twice.calls.length, 2); // never more than one repair
  assert.strictEqual(r2.repair, false);
  assert.ok(r2.problems.includes('parse'));

  const once = fake([GOOD]);
  assert.strictEqual((await runCase({ id: 'h', ask: 'x' }, { chat: once.chat, cfg })).repair, null);
  assert.strictEqual(once.calls.length, 1);
});

test('grading: either of A|B counts, Sticky and Reminder only when asked', () => {
  const a = checkAnswer(`root = Stack([pet, s, l])
pet = Pet("noted!")
s = Sticky("buy milk")
l = List(["a"])`);
  const g = grade({ id: 'x', ask: '', want: ['Checklist|List'] }, a, {});
  assert.deepStrictEqual(g.missing, []);
  assert.deepStrictEqual(g.unwanted, ['Sticky']);
  assert.deepStrictEqual(grade({ id: 'y', ask: '', want: ['Sticky'] }, a, {}).unwanted, []);
  assert.deepStrictEqual(grade({ id: 'z', ask: '', want: ['Table'] }, a, {}).missing, ['Table']);
});

test('the prompt set is big, varied and only names real components', () => {
  assert.ok(CASES.length >= 40);
  assert.strictEqual(new Set(CASES.map((c) => c.id)).size, CASES.length);
  assert.ok(CASES.filter((c) => c.easy).length >= 8);
  const names = Object.keys(library.toJSONSchema().$defs || {});
  for (const c of CASES)
    for (const w of [...(c.want || []), ...(c.avoid || [])])
      for (const n of w.split('|')) assert.ok(names.includes(n), `${c.id}: ${n}`);
});

test('offline runs never touch the network, and a live run needs an explicit key', async () => {
  const realFetch = global.fetch,
    realLog = console.log,
    key = process.env.PIXPAW_EVAL_KEY;
  global.fetch = () => assert.fail('no network offline');
  console.log = () => {};
  delete process.env.PIXPAW_EVAL_KEY;
  try {
    const s = await main(['--easy']);
    assert.strictEqual(s.prompts, CASES.filter((c) => c.easy).length);
    assert.strictEqual(s.errors, 0);
    await assert.rejects(main(['--provider', 'openai', '--limit', '1']), /PIXPAW_EVAL_KEY/);
  } finally {
    global.fetch = realFetch;
    console.log = realLog;
    if (key !== undefined) process.env.PIXPAW_EVAL_KEY = key;
  }
  assert.strictEqual(summary([]).prompts, 0);
  assert.strictEqual(redact('401: bad key sk-123', 'sk-123'), '401: bad key ***');
});
