// Pixpaw Talk: the OpenUI library, the stream cleanup, the demo answers and the pixel art view builder.
const test = require('node:test');
const assert = require('node:assert');
const { createParser, createStreamingParser } = require('@openuidev/lang-core');
const { library, systemPrompt, EXAMPLE } = require('../src/talk/library');
const { cleanOpenUI, readSSE, repairNote, fixRoot, fixArgs } = require('../src/talk/llm');
const { ANSWERS, FALLBACK, pickAnswer, demoAnswer } = require('../src/talk/demo');
const { view, actionSteps, petLines, effects, fmt } = require('../src/talk-view');

const schema = library.toJSONSchema();
const parse = (src) => createParser(schema, 'Stack').parse(src);
const stateStore = () => {
  const m = new Map();
  return (k, init) => (m.has(k) ? m.get(k) : (m.set(k, structuredClone(init)), m.get(k)));
};
// every vnode in a tree, depth first
const all = (v, out = []) => (v ? (out.push(v), v.kids.forEach((k) => all(k, out)), out) : out);
const byClass = (v, cls) => all(v).filter((n) => n.cls.split(' ').includes(cls));

test('the system prompt lists every component and the PetDo action', () => {
  const p = systemPrompt({ petName: 'Mochi' });
  assert.match(p, /You are Mochi/);
  for (const name of ['Stack(', 'Pet(', 'Card(', 'Checklist(', 'Timer(', 'Choice(', 'Table(', '@PetDo('])
    assert.ok(p.includes(name), name);
});

test('the prompt example and every demo answer parse with no errors and reach every statement', () => {
  for (const src of [EXAMPLE, FALLBACK, ...ANSWERS.map((a) => a.text)]) {
    const r = parse(src);
    assert.ok(r.root, src.slice(0, 40));
    assert.deepStrictEqual(r.meta.errors, [], src.slice(0, 40));
    assert.deepStrictEqual(r.meta.orphaned, [], src.slice(0, 40));
    assert.deepStrictEqual(r.meta.unresolved, [], src.slice(0, 40));
    // and the view builder draws a Pet line first
    const v = view(r.root, stateStore());
    assert.strictEqual(v.kids[0].fx?.kind, 'line');
    assert.strictEqual(v.kids[0].fx?.done, true);
  }
});

test('streaming: the view grows as text arrives and never throws on a cut off statement', () => {
  const sp = createStreamingParser(schema, 'Stack');
  const src = ANSWERS.find((a) => a.match.test('focus')).text;
  let last = 0;
  for (let i = 1; i <= src.length; i += 3) {
    const r = sp.set(src.slice(0, i), false);
    const v = view(r.root, stateStore());
    const n = all(v).length;
    assert.ok(n >= last - 3, `shrank at ${i}`); // nodes can flicker by one while a token is half typed
    last = Math.max(last, n);
  }
  const final = sp.set(src, true);
  assert.strictEqual(final.meta.incomplete, false);
  assert.ok(byClass(view(final.root, stateStore()), 'timer').length === 1);
});

test('partial nodes are marked so the panel can show them as still arriving', () => {
  const sp = createStreamingParser(schema, 'Stack');
  const r = sp.set('root = Stack([c])\nc = Card([Text("hello wor', false);
  const v = view(r.root, stateStore());
  assert.ok(all(v).some((n) => n.cls.includes('partial')));
});

test('widgets: checklist, timer, stat, progress, table and choice', () => {
  const st = stateStore();
  const r = parse(`root = Stack([pet, c, row, tb, ch])
pet = Pet("hi", "excited")
c = Card([todo, tm], "Plan", "info")
todo = Checklist(["a", "b"], "Do")
tm = Timer(2, "Focus")
row = Row([Stat("Tasks", "2"), Progress("Done", 150)])
tb = Table(["x", "y"], [["1", "2"], ["3", "4"]])
ch = Choice("Pick", ["one", "two"])`);
  const v = view(r.root, st);
  assert.strictEqual(byClass(v, 'check-item').length, 2);
  assert.deepStrictEqual(byClass(v, 'check-item')[1].ev, { kind: 'check', key: 'todo', i: 1, count: 2, complete: true });
  assert.strictEqual(byClass(v, 'timer-time')[0].text, '2:00');
  assert.strictEqual(byClass(v, 'stat-value')[0].text, '2');
  assert.match(byClass(byClass(v, 'progress')[0], 'fill')[0].attrs.style, /width:100%/); // 150 is clamped
  assert.strictEqual(all(v).filter((n) => n.tag === 'td').length, 4);
  assert.deepStrictEqual(
    byClass(v, 'choice-opts')[0].kids.map((b) => b.ev.steps[0]),
    [
      { type: 'ask', message: 'one' },
      { type: 'ask', message: 'two' },
    ],
  );
  assert.deepStrictEqual(petLines(v), [{ key: 'pet', kind: 'line', text: 'hi', mood: 'excited', done: true }]);
  assert.match(byClass(v, 'card')[0].cls, /tone-info/);

  // ticking every item marks the list done; a running timer keeps its time across re-renders
  st('todo').done = [true, true];
  Object.assign(st('tm'), { left: 61, running: true });
  const v2 = view(r.root, st);
  assert.match(byClass(v2, 'checklist')[0].cls, /all-done/);
  assert.strictEqual(byClass(v2, 'timer-time')[0].text, '1:01');
  assert.strictEqual(st('tm').label, 'Focus');
});

test('button actions: ToAssistant, OpenUrl, PetDo, Action([...]) and no action', () => {
  const r = parse(`root = Stack([b])
b = Buttons([b1, b2, b3, b4, b5])
b1 = Button("More", @ToAssistant("Tell me more"))
b2 = Button("Site", @OpenUrl("https://openui.com"))
b3 = Button("Dance", @PetDo("play"))
b4 = Button("Both", Action([@PetDo("wave"), @ToAssistant("next")]))
b5 = Button("Just a label")`);
  const steps = byClass(view(r.root, stateStore()), 'btn').map((b) => b.ev.steps);
  assert.deepStrictEqual(steps, [
    [{ type: 'ask', message: 'Tell me more' }],
    [{ type: 'url', url: 'https://openui.com' }],
    [{ type: 'pet', move: 'play' }],
    [
      { type: 'pet', move: 'wave' },
      { type: 'ask', message: 'next' },
    ],
    [{ type: 'ask', message: 'Just a label' }],
  ]);
});

test('OpenUrl only allows http and https links', () => {
  const r = parse(`root = Stack([b])\nb = Button("x", @OpenUrl("file:///etc/passwd"))`);
  assert.deepStrictEqual(byClass(view(r.root, stateStore()), 'btn')[0].ev.steps, []);
  assert.deepStrictEqual(actionSteps(null, 'Hi'), [{ type: 'ask', message: 'Hi' }]);
});

test('unknown components and junk are skipped, not drawn', () => {
  assert.strictEqual(view(null, stateStore()), null);
  assert.strictEqual(view({ type: 'element', typeName: 'Nope', props: {} }, stateStore()), null);
  const v = view({ type: 'element', typeName: 'Text', props: { text: { evil: true } } }, stateStore());
  assert.strictEqual(v.text, '');
});

test('cleanOpenUI strips fences, thinking and chatter before root', () => {
  assert.strictEqual(cleanOpenUI('```openui\nroot = Stack([])\n```'), 'root = Stack([])');
  assert.strictEqual(cleanOpenUI('<think>hmm</think>\nSure! Here:\nroot = Stack([a])'), 'root = Stack([a])');
  assert.strictEqual(cleanOpenUI('<think>still thinking about root = '), '');
  assert.strictEqual(cleanOpenUI('root = Stack([a])\n``'), 'root = Stack([a])\n');
  assert.strictEqual(cleanOpenUI('pet = Pet("Hi")\nroot = Stack([pet])'), 'pet = Pet("Hi")\nroot = Stack([pet])');
  assert.strictEqual(
    cleanOpenUI('```openui\nroot = Stack([pet])\npet = Pet("Hi")\n```\nHope that helps!'),
    'root = Stack([pet])\npet = Pet("Hi")',
  );
});

test('readSSE pulls text deltas out of a chat completion stream, across chunk boundaries', () => {
  let out = '';
  const add = (d) => (out += d);
  const a = 'data: {"choices":[{"delta":{"content":"root = "}}]}\n\ndata: {"choices":[{"del';
  const rest = readSSE(a, add);
  readSSE(rest + 'ta":{"content":"Stack([])"}}]}\n\ndata: [DONE]\n', add);
  assert.strictEqual(out, 'root = Stack([])');
  assert.throws(() => readSSE('data: {"error":{"message":"rate limited"}}\n', add), /rate limited/);
});

test('demo answers are picked by keyword and stream to the full text', async () => {
  assert.match(pickAnswer([{ role: 'user', content: 'help me focus for my exam' }]), /Timer\(25/);
  assert.match(pickAnswer([{ role: 'user', content: 'plan my day' }]), /Checklist/);
  assert.strictEqual(pickAnswer([{ role: 'user', content: 'zzz' }]), FALLBACK);
  const seen = [];
  const full = await demoAnswer([{ role: 'user', content: 'tell me a joke' }], { onText: (t) => seen.push(t), delay: 0 });
  assert.ok(seen.length > 10);
  assert.strictEqual(seen.at(-1), full);
});

test('fmt shows minutes and seconds', () => {
  assert.strictEqual(fmt(0), '0:00');
  assert.strictEqual(fmt(59.2), '1:00');
  assert.strictEqual(fmt(1500), '25:00');
});

test('repairNote asks for a fix only when something was dropped', () => {
  assert.strictEqual(repairNote(EXAMPLE, parse(EXAMPLE)), null);
  const bad = 'root = Stack([c, missing])\nc = Card("Title first", [Text("x")])';
  const note = repairNote(bad, parse(bad));
  assert.match(note, /c: field/);
  assert.match(note, /`missing` is used but never defined/);
  assert.match(repairNote('', parse('')), /empty/);
});

test('Sticky and Reminder become one-time desktop effects', () => {
  const st = stateStore();
  const r = parse(`root = Stack([pet, n, rm])
pet = Pet("Got it!")
n = Sticky("Buy cat food", "pink")
rm = Reminder(20, "Drink water")`);
  const v = view(r.root, st);
  assert.deepStrictEqual(
    effects(v).map((e) => e.kind),
    ['line', 'sticky', 'reminder'],
  );
  assert.deepStrictEqual(effects(v)[1], { key: 'n', kind: 'sticky', text: 'Buy cat food', color: 'pink', done: true });
  assert.strictEqual(byClass(v, 'reminder-when')[0].text, 'in 20 min');
  st('rm').cancelled = true;
  assert.strictEqual(byClass(view(r.root, st), 'reminder-when')[0].text, 'cancelled');
});

test('Wear puts a hat on the pet once, and none takes it off', () => {
  const r = parse('root = Stack([w, o])\nw = Wear("santa")\no = Wear("none")');
  const v = view(r.root, stateStore());
  assert.deepStrictEqual(
    effects(v).map((e) => e.item),
    ['santa', 'none'],
  );
  assert.deepStrictEqual(byClass(v, 'btn')[0].ev, { kind: 'wear', item: 'none' });
  assert.strictEqual(byClass(v, 'wear-text')[1].text, 'hat off');
});

test('DrawHat draws a pixel grid, fills in while streaming, and is a live effect', () => {
  const sp = createStreamingParser(schema, 'Stack');
  const src = 'root = Stack([h])\nh = DrawHat([".G.", "GWG", "GGG"], "frog")';
  const mid = view(sp.set(src.slice(0, src.indexOf('"GGG"')), false).root, stateStore());
  const end = view(sp.set(src, true).root, stateStore());
  assert.ok(byClass(mid, 'drawhat').length === 1);
  assert.strictEqual(all(end).filter((n) => n.tag === 'i').length, 9);
  assert.deepStrictEqual(effects(end)[0], { key: 'h', kind: 'drawhat', rows: ['.G.', 'GWG', 'GGG'], done: true, live: true });
});

test('Guard matches distracting window titles, and never its own windows', () => {
  const { matcher } = require('../src/talk/guard');
  const bad = matcher(['YouTube', 'X', 'Reddit']);
  assert.ok(bad('lofi beats to study to - YouTube - Google Chrome'));
  assert.ok(bad('Home / X — Mozilla Firefox'));
  assert.ok(bad('r/cats - Reddit'));
  assert.ok(!bad('main.js - pixpaw - Visual Studio Code'));
  assert.ok(!bad('Windows x64 build log'));
  assert.ok(!bad('Pixpaw Talk YouTube'));
  assert.ok(!bad(''));
});

test('clip in demo mode turns copied text into steps, skipping greetings and sign offs', () => {
  const t = pickAnswer([
    {
      role: 'user',
      content:
        'Turn this text I copied into cards:\n\nHi team,\nReview the deck by Friday. Book the room.\n- send invoices\nThanks!',
    },
  ]);
  const r = parse(t);
  assert.deepStrictEqual(r.meta.errors, []);
  const items = byClass(view(r.root, stateStore()), 'check-item').map((b) => b.kids[1].text);
  assert.deepStrictEqual(items, ['Review the deck by Friday.', 'Book the room.', 'send invoices']);
});

test('a forgotten root or loose parts get patched locally, and sloppy answers still draw', () => {
  // no root at all: the loose parts become the answer, the Pet first
  const noRoot = parse(fixRoot('c = Card([Text("a")], "Plan")\npet = Pet("hi!")'));
  assert.deepStrictEqual(noRoot.meta.errors, []);
  assert.strictEqual(noRoot.root.props.children[0].typeName, 'Pet');
  // buttons defined but never put in the tree
  const fixed = fixRoot('root = Stack([pet])\npet = Pet("yo")\nbtns = Buttons([b])\nb = Button("more")');
  assert.match(fixed.split('\n')[0], /root = Stack\(\[pet, btns\]\)/);
  assert.deepStrictEqual(parse(fixed).meta.orphaned, []);
  // a name inside a string doesn't count as a use
  assert.match(fixRoot('root = Stack([t])\nt = Text("see note")\nnote = Sticky("x")'), /Stack\(\[t, note\]\)/);
  // nothing loose: untouched
  const ok = 'root = Stack([pet])\npet = Pet("hi")';
  assert.strictEqual(fixRoot(ok), ok);
  // mistakes real models make never throw in the view
  for (const src of [
    'root = Stack([pet])\npet = Pet(text: "hi", mood: "happy")',
    'root = Card([Text("hello")], "Hi")',
    'root = Stack([c])\nc = Checklist([{text: "a"}, "b"])',
    'root = Stack([t])\nt = Timer("25", "Focus")',
    'root = Stack([t])\nt = Table(["a", "b"], [["1"], ["2", "3", "4"]])',
    'root = Stack([b])\nb = Buttons([[Button("a")]])',
    'root = Stack([h])\nh = DrawHat(["RRRRRRRRRRRRRRRRRRRR", 5, null])',
    'root = Stack([p])\np = Progress("x", 500)',
    'root = Stack([i])\ni = Image("https://example.com/x.png")',
    'root = Stack([])',
  ]) {
    const r = parse(src);
    assert.doesNotThrow(() => view(r.root, stateStore()), src);
  }
});

test('named arguments and numbers in quotes are fixed locally, strings and objects untouched', () => {
  const src = [
    'root = Stack([pet, t, b])',
    'pet = Pet(text: "focus: go!", mood: "happy")',
    't = Timer(minutes: "25", label: "Deep work")',
    'b = Button("More", @ToAssistant("more", {id: 4, note: "a:b"}), variant: "secondary")',
  ].join('\n');
  const before = parse(src);
  assert.ok(before.meta.errors.length > 0);
  const after = parse(fixArgs(src));
  assert.deepStrictEqual(after.meta.errors, []);
  const [pet, timer, btn] = after.root.props.children;
  assert.strictEqual(pet.props.text, 'focus: go!');
  assert.strictEqual(timer.props.minutes, 25);
  assert.strictEqual(btn.props.variant, 'secondary');
  assert.match(fixArgs(src), /\{id: 4, note: "a:b"\}/);
});

test('OpenUI Cloud marker lines are dropped from the stream', () => {
  const src = ']]>openui:meta {"a":1}\nroot = Stack([pet])\n]]>openui:usage {}\npet = Pet("hi")\n]>openui:done';
  assert.strictEqual(cleanOpenUI(src), 'root = Stack([pet])\npet = Pet("hi")\n');
  assert.deepStrictEqual(parse(cleanOpenUI(src)).meta.errors, []);
});
