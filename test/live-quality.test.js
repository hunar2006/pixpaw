// Focused offline tests for live provider streaming, malformed OpenUI recovery,
// compact prompt guidance, and OpenUI Cloud config preservation.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createParser } = require('@openuidev/lang-core');
const { library, systemPrompt, EXAMPLES, HATS } = require('../src/talk/library');
const { PROVIDERS, cleanOpenUI, readSSE, streamChat, repairNote, fixRoot, fixArgs } = require('../src/talk/llm');
const { checkAnswer } = require('../src/talk/answer');
const { view } = require('../src/talk-view');
const { runCase } = require('../scripts/eval');

const schema = library.toJSONSchema();
const parse = (src) => createParser(schema, 'Stack').parse(src);
const stateStore = () => {
  const m = new Map();
  return (k, init) => (m.has(k) ? m.get(k) : (m.set(k, structuredClone(init)), m.get(k)));
};

function sseStream(chunks) {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(ctrl) {
      for (const c of chunks) ctrl.enqueue(enc.encode(c));
      ctrl.close();
    },
  });
}

async function withMockFetch(impl, fn) {
  const realFetch = global.fetch;
  global.fetch = impl;
  try {
    return await fn();
  } finally {
    global.fetch = realFetch;
  }
}

test('readSSE handles content part arrays, message fallback, reasoning silence, and provider errors', () => {
  let out = '';
  const add = (d) => (out += d);
  readSSE(
    [
      'data: {"choices":[{"delta":{"reasoning_content":"hidden thought"}}]}',
      'data: {"choices":[{"delta":{"content":[{"type":"text","text":"root = "},{"type":"text","text":"Stack([pet])"}]}}]}',
      'data: {"choices":[{"message":{"content":"\\npet = Pet(\\"hi there!\\")"}}]}',
      'data: [DONE]',
      '',
    ].join('\n'),
    add,
  );
  assert.equal(out, 'root = Stack([pet])\npet = Pet("hi there!")');
  assert.throws(() => readSSE('data: {"error":"overloaded"}\n', add), /overloaded/);
  assert.throws(() => readSSE('data: {"type":"error","message":"bad stream"}\n', add), /bad stream/);
});

test('streamChat handles SSE, non-SSE JSON, mislabeled SSE, empty repair turns, and abort/timeout', async () => {
  const requests = [];
  await withMockFetch(
    async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body), headers: init.headers });
      if (url.endsWith('/sse/chat/completions')) {
        return new Response(
          sseStream([
            'data: {"choices":[{"delta":{"content":"root = Stack([pet])\\n"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"pet = Pet(\\"all set!\\")"}}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
        );
      }
      if (url.endsWith('/json-empty/chat/completions')) {
        return new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/json-err/chat/completions')) {
        return new Response(JSON.stringify({ error: { message: 'quota hit' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/plain-sse/chat/completions')) {
        return new Response('data: {"choices":[{"delta":{"content":"root = Stack([pet])"}}]}\n\ndata: [DONE]\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        });
      }
      if (url.endsWith('/html/chat/completions')) {
        return new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      }
      throw new Error('unexpected url: ' + url);
    },
    async () => {
      const repairMsgs = [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'wear a wizard hat' },
        { role: 'assistant', content: '' },
        { role: 'user', content: 'fix it' },
      ];
      const seen = [];
      const sseText = await streamChat({
        provider: 'nebius',
        baseUrl: 'https://example.invalid/sse',
        apiKey: 'k',
        model: PROVIDERS.nebius.model,
        messages: repairMsgs,
        onText: (t) => seen.push(t),
      });
      assert.equal(sseText, 'root = Stack([pet])\npet = Pet("all set!")');
      assert.equal(seen.at(-1), sseText);
      // caller messages are not mutated, while outgoing empty assistant content is filled for strict gateways
      assert.equal(repairMsgs[2].content, '');
      assert.equal(requests[0].body.messages[2].content, '(empty response)');
      assert.equal(requests[0].body.reasoning_effort, 'none');

      // JSON response with empty content returns '' (letting session/eval run one repair instead of crashing)
      const empty = await streamChat({
        provider: 'openai',
        baseUrl: 'https://example.invalid/json-empty',
        apiKey: 'k',
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
        onText: () => {},
      });
      assert.equal(empty, '');

      // HTTP 200 JSON error surfaces the provider error message
      await assert.rejects(
        streamChat({
          provider: 'openai',
          baseUrl: 'https://example.invalid/json-err',
          apiKey: 'k',
          model: 'm',
          messages: [{ role: 'user', content: 'hi' }],
          onText: () => {},
        }),
        /quota hit/,
      );

      // SSE sent with text/plain header still parses cleanly
      const plain = await streamChat({
        provider: 'custom',
        baseUrl: 'https://example.invalid/plain-sse',
        apiKey: '',
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
        onText: () => {},
      });
      assert.equal(plain, 'root = Stack([pet])');

      // Wrong endpoint returning 200 HTML is rejected
      await assert.rejects(
        streamChat({
          provider: 'custom',
          baseUrl: 'https://example.invalid/html',
          apiKey: '',
          model: 'm',
          messages: [{ role: 'user', content: 'hi' }],
          onText: () => {},
        }),
        /chat completion/i,
      );
    },
  );
  // only the selected endpoints were called
  assert.equal(requests.length, 5);
});

test('the end marker closes a live answer even when the connection stays open', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(
        new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\ndata: {"error":"too late"}\n',
        ),
      );
    },
    cancel() {
      cancelled = true;
    },
  });
  await withMockFetch(
    async () => new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
    async () => {
      const answer = await streamChat({ provider: 'custom', baseUrl: 'https://example.invalid', messages: [], onText() {} });
      assert.equal(answer, 'hi');
      assert.ok(cancelled);
    },
  );
});

test('streamChat preserves user abort and turns quiet stalls into a timeout error', async () => {
  await withMockFetch(
    (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }),
    async () => {
      const ac = new AbortController();
      setTimeout(() => ac.abort(), 15);
      await assert.rejects(
        streamChat({
          provider: 'openai',
          baseUrl: 'https://example.invalid/v1',
          apiKey: 'k',
          model: 'm',
          messages: [{ role: 'user', content: 'hi' }],
          signal: ac.signal,
          timeoutMs: 5000,
          onText: () => {},
        }),
        (err) => err.name === 'AbortError',
      );

      await assert.rejects(
        streamChat({
          provider: 'openai',
          baseUrl: 'https://example.invalid/v1',
          apiKey: 'k',
          model: 'm',
          messages: [{ role: 'user', content: 'hi' }],
          timeoutMs: 25,
          onText: () => {},
        }),
        /timed out/i,
      );
    },
  );
});

test('cleanOpenUI handles CRLF, thinking variants, prefilled </think>, stray </think>, fences, and data-first programs', () => {
  assert.equal(
    cleanOpenUI('<thinking>let me plan</thinking>\r\n```openui-lang\r\nroot = Stack([pet])\r\npet = Pet("hi!")```'),
    'root = Stack([pet])\npet = Pet("hi!")',
  );
  // prefilled <think> template where only </think> appears in the completion
  assert.equal(
    cleanOpenUI('hat = DrawHat(["..."])\n</think>\nroot = Stack([pet, hat])\npet = Pet("magic time!")\nhat = Wear("wizard")'),
    'root = Stack([pet, hat])\npet = Pet("magic time!")\nhat = Wear("wizard")',
  );
  // stray trailing </think> never wipes a valid answer
  assert.equal(cleanOpenUI('root = Stack([pet])\npet = Pet("hi!")\n</think>'), 'root = Stack([pet])\npet = Pet("hi!")\n');
  // partial OpenUI Cloud marker at end of a streaming chunk is hidden
  assert.equal(cleanOpenUI('root = Stack([pet])\n]]>open'), 'root = Stack([pet])\n');
  // data array declared before root is preserved
  const dataFirst = 'items = ["Milk", "Oats"]\nroot = Stack([pet, todo])\npet = Pet("got it!")\ntodo = Checklist(items)';
  assert.equal(cleanOpenUI('Sure!\n' + dataFirst), dataFirst);
  assert.deepEqual(parse(cleanOpenUI(dataFirst)).meta.errors, []);
  // multiple fences: pick the one with OpenUI assignments
  assert.equal(
    cleanOpenUI('Note:\n```\nhello\n```\n```openui\nroot = Stack([pet])\npet = Pet("hi!")\n```'),
    'root = Stack([pet])\npet = Pet("hi!")',
  );
});

test('fixArgs and checkAnswer recover common malformed model outputs locally without a second call', () => {
  const sloppy = [
    'const root = Stack([pet, card, btns])',
    'const pet = Pet(text: "all split up!", mood: "Curious")',
    'card = Card([row, tbl, tm, g, l, n], "Plan", "Info")',
    'row = Row([Stat("Budget", 500), Progress("Done", "60%")])',
    'tbl = Table(["Part", "Amount"], [["Food", 200], ["Bus", 75.5]])',
    'tm = Timer("25 min", "Focus")',
    'g = Guard(["YouTube"], "25 min", "eyes back here!")',
    'l = List(["Step one", "Step two"], "true")',
    'n = Sticky("bring oats", "Blue")',
    'btns = Buttons([b1, b2])',
    'b1 = Button("More", ToAssistant("tell me more"), "Secondary")',
    'b2 = Button("Dance", PetDo("Play"))',
  ].join('\n');

  const checked = checkAnswer(sloppy);
  assert.equal(checked.note, null);
  assert.equal(checked.patched, true);
  assert.deepEqual(checked.meta.errors, []);
  assert.deepEqual(checked.meta.unresolved, []);
  assert.deepEqual(checked.pet, { text: 'all split up!', mood: 'curious' });
  assert.doesNotThrow(() => view(checked.root, stateStore()));

  // single-quoted strings and action strings are untouched by fixArgs
  const quoted = `root = Stack([pet, t])\npet = Pet('hi, note: ok')\nt = Text("Mention ToAssistant( here")`;
  assert.equal(fixArgs(quoted), quoted);
  const data = `x = Text('Wear("CROWN") and Timer("15")')\ny = Table(["Test"], [["item 12"], [name2]])`;
  assert.equal(fixArgs(data), data);
});

test('fixRoot handles multiline references, non-Stack roots, inline commas, loose data vars, and multiline Stacks', () => {
  // multiline Card keeps todo referenced (not duplicated into root)
  const multiCard = [
    'root = Stack([pet, card])',
    'pet = Pet("ready!")',
    'card = Card([',
    '  todo',
    '], "Tasks")',
    'todo = Checklist(["One", "Two"])',
  ].join('\n');
  assert.equal(fixRoot(multiCard), multiCard);

  // inline commas inside root Stack strings survive when attaching loose buttons
  const inlineComma = 'root = Stack([Pet("hi, friend!")])\nbtns = Buttons([b])\nb = Button("More")';
  const fixedInline = fixRoot(inlineComma);
  assert.match(fixedInline, /Pet\("hi, friend!"\), btns/);
  assert.equal(checkAnswer(inlineComma).note, null);

  // non-Stack root (root = Card(...)) gets wrapped into root = Stack([pet, _root])
  const cardRoot = 'pet=Pet("cozy time!")\nroot = Card([Text("Done")], "Note")';
  const wrapped = checkAnswer(cardRoot);
  assert.equal(wrapped.note, null);
  assert.equal(wrapped.root.typeName, 'Stack');
  assert.equal(wrapped.root.props.children[0].typeName, 'Pet');
  assert.equal(wrapped.root.props.children[1].typeName, 'Card');

  // loose non-component data variable is not stuffed into Stack
  const looseData = 'root = Stack([pet])\npet = Pet("hi!")\nunused = ["a", "b"]';
  assert.equal(fixRoot(looseData), looseData);

  // multiline root Stack attaches loose parts cleanly
  const multiStack = 'root = Stack([\n  pet\n])\npet = Pet("hi!")\ncard = Card([Text("ok")], "Box")';
  const fixedMulti = checkAnswer(multiStack);
  assert.equal(fixedMulti.note, null);
  assert.equal(fixedMulti.root.props.children.length, 2);
});

test('repairNote catches empty answers, empty Stacks, non-Stack roots, and orphaned parts; one retry recovers empty replies', async () => {
  assert.match(repairNote('', parse('')), /empty.*root = Stack/i);
  assert.match(repairNote('root = Stack([])', parse('root = Stack([])')), /no children/i);
  assert.match(repairNote('root = Card([Text("x")])', parse('root = Card([Text("x")])')), /Stack/);
  const withOrphan = 'root = Stack([pet])\npet = Pet("hi!")\nunused = ["a"]';
  assert.match(repairNote(withOrphan, parse(withOrphan)), /`unused` was defined/);

  // mirrors the two Nebius empty first replies fixed by a single repair round
  const calls = [];
  const replies = ['', 'root = Stack([pet, hat])\npet = Pet("party time!", "excited")\nhat = Wear("party")'];
  const r = await runCase(
    { id: 'birthday', ask: "it's my birthday today", want: ['Wear'] },
    {
      cfg: { provider: 'nebius', baseUrl: PROVIDERS.nebius.baseUrl, model: PROVIDERS.nebius.model, apiKey: '' },
      chat: async ({ messages, onText }) => {
        calls.push(messages);
        const t = replies[calls.length - 1];
        if (t) onText(t);
        return t;
      },
    },
  );
  assert.equal(calls.length, 2);
  assert.equal(r.firstClean, false);
  assert.equal(r.repair, true);
  assert.equal(r.clean, true);
  assert.deepEqual(r.problems, []);
});

test('prompt guidance, examples, and OpenUI Cloud config stay valid, compact, and clean', () => {
  assert.ok(EXAMPLES.length >= 2);
  for (const src of EXAMPLES) {
    const a = checkAnswer(src);
    assert.equal(a.note, null, src);
    assert.equal(a.patched, false, src);
    assert.ok(a.pet && a.petShort && a.petLower, src);
    assert.ok(!a.pet.text.includes('-'), `hyphen in pet line: ${a.pet.text}`);
    assert.doesNotThrow(() => view(a.root, stateStore()));
  }

  const prompt = systemPrompt({ petName: 'Mango' });
  // Wear lists built-in hats including wizard, and separates DrawHat for custom accessories
  for (const hat of HATS) assert.ok(prompt.includes(hat), hat);
  assert.match(prompt, /built in.*Wear|Wear.*built in/i);
  assert.match(prompt, /DrawHat.*NOT in Wear|not one of Wear/i);
  // Breakdowns use Table/Stat/List while Progress is for completion toward a goal
  assert.match(prompt, /Table.*breakdown|breakdown.*Table/i);
  assert.match(prompt, /Progress.*goal|goal.*Progress/i);
  // Short lowercase no-hyphen Pet line guidance
  assert.match(prompt, /no hyphens/i);
  assert.match(prompt, /24 char/i);

  // OpenUI Cloud config block remains valid JSON and preserves schema + actions + examples
  const cloud = systemPrompt({ petName: 'Mango', cloud: true });
  assert.ok(cloud.startsWith(']]>openui:config\n'));
  const cfg = JSON.parse(cloud.slice(']]>openui:config\n'.length));
  assert.equal(cfg.chatLibrary.root, 'Stack');
  assert.ok(cfg.chatLibrary.actions.PetDo);
  for (const name of ['Stack', 'Pet', 'Card', 'Row', 'Table', 'Stat', 'Progress', 'Wear', 'DrawHat', 'Guard', 'Timer'])
    assert.ok(cfg.chatLibrary.schema.$defs[name], name);
  assert.equal(cfg.systemPromptOptions.examples.length, EXAMPLES.length);
});
