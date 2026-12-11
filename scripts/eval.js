// Model eval for Pixpaw Talk: asks each prompt in eval-prompts.js through the production prompt, stream
// cleanup, parser and one repair round (like session.js), then sums up parse success, pet lines and
// component choices. Offline by default (demo answers, no network). See --help.
const { parseArgs } = require('node:util');
const fs = require('node:fs');
const { systemPrompt } = require('../src/talk/library');
const { PROVIDERS, streamChat } = require('../src/talk/llm');
const { pickAnswer } = require('../src/talk/demo');
const { checkAnswer } = require('../src/talk/answer');
const CASES = require('./eval-prompts');

const HELP = `Usage: node scripts/eval.js [options]

  (no options)          offline: demo answers, no network, no key
  --easy                only the quick subset
  --only id,id          only these prompt ids
  --limit N             at most N prompts
  --provider NAME       live model: ${Object.keys(PROVIDERS)
    .filter((p) => p !== 'demo')
    .join(', ')}
  --model NAME          override the provider's default model
  --base-url URL        override the provider's base URL (needed for custom)
  --gap SECONDS         wait between requests (free tiers), default 0
  --out FILE            write every answer and grade as JSON
  --show                print the OpenUI Lang of answers that missed something

A live run reads the key from the PIXPAW_EVAL_KEY environment variable only (never the app's
saved key), sends prompts one at a time, at most 2 requests per prompt (answer plus one repair),
and stops at the first refused key or rate limit.`;

const AVOID = ['Sticky', 'Reminder'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// demo answers straight from the canned list, without the streaming delay
const demoChat = async ({ messages, onText }) => {
  const text = pickAnswer(messages);
  onText(text);
  return text;
};

// one prompt, the way session.ask runs it: answer, then one repair if the parse dropped anything
async function runCase(c, { chat, cfg, petName = 'Mango' }) {
  const messages = [
    { role: 'system', content: systemPrompt({ petName, cloud: !!PROVIDERS[cfg.provider]?.cloud }) },
    { role: 'user', content: c.ask },
  ];
  const call = (msgs) => chat({ ...cfg, messages: msgs, onText: () => {} });
  const started = Date.now();
  let out = checkAnswer(await call(messages));
  const first = out;
  let repair = null; // null: not needed; true or false: whether the fix parsed cleanly
  if (out.note && cfg.provider !== 'demo') {
    const fixed = checkAnswer(
      await call([...messages, { role: 'assistant', content: out.source }, { role: 'user', content: out.note }]),
    );
    repair = !fixed.note;
    if (fixed.root) out = fixed; // session.js keeps the fix whenever it has a root
  }
  return grade(c, out, { firstClean: !first.note, repair, ms: Date.now() - started, firstNote: first.note });
}

function grade(c, out, extra) {
  const want = c.want || [];
  const avoid = [...AVOID.filter((a) => !want.some((w) => w.split('|').includes(a))), ...(c.avoid || [])];
  const missing = want.filter((w) => !w.split('|').some((name) => out.components.includes(name)));
  const unwanted = avoid.filter((name) => out.components.includes(name));
  const clean = !!out.root && !out.note;
  const problems = [
    !clean && 'parse',
    !out.pet && 'no pet line first',
    out.pet && !out.petShort && `long pet line "${out.pet.text}"`,
    missing.length && `missing ${missing.join(', ')}`,
    unwanted.length && `unasked ${unwanted.join(', ')}`,
  ].filter(Boolean);
  return {
    id: c.id,
    ask: c.ask,
    clean,
    patched: out.patched,
    pet: out.pet,
    petShort: out.petShort,
    petLower: out.petLower,
    components: [...new Set(out.components)],
    wanted: want.length,
    missing,
    unwanted,
    orphaned: out.meta?.orphaned?.length || 0,
    chars: out.source.length,
    problems,
    source: out.source,
    note: out.note,
    ...extra,
  };
}

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');

function summary(results) {
  const ok = results.filter((r) => !r.error);
  const n = ok.length;
  const count = (f) => ok.filter(f).length;
  const needed = ok.filter((r) => r.repair !== null);
  const wanted = ok.filter((r) => r.wanted);
  const median = (key) => {
    const a = ok.map((r) => r[key]).sort((a, b) => a - b);
    return n ? (a[Math.floor((n - 1) / 2)] + a[Math.floor(n / 2)]) / 2 : 0;
  };
  return {
    prompts: results.length,
    errors: results.length - n,
    firstTryClean: `${count((r) => r.firstClean)}/${n} (${pct(
      count((r) => r.firstClean),
      n,
    )})`,
    locallyPatched: count((r) => r.patched),
    finalClean: `${count((r) => r.clean)}/${n} (${pct(
      count((r) => r.clean),
      n,
    )})`,
    repairs: `${count((r) => r.repair === true)}/${needed.length} fixed`,
    petFirst: pct(
      count((r) => r.pet),
      n,
    ),
    petShort: pct(
      count((r) => r.petShort),
      n,
    ),
    petLowercase: pct(
      count((r) => r.petLower),
      n,
    ),
    wantedComponents: pct(wanted.filter((r) => !r.missing.length).length, wanted.length),
    unaskedComponents: count((r) => r.unwanted.length),
    orphanedStatements: ok.reduce((s, r) => s + r.orphaned, 0),
    medianMs: median('ms'),
    medianChars: median('chars'),
  };
}

// a key never reaches the screen or the report, even inside a provider's error body
const redact = (s, key) => (key ? String(s).split(key).join('***') : String(s));

async function main(argv) {
  const { values: o } = parseArgs({
    args: argv,
    options: {
      provider: { type: 'string', default: 'demo' },
      model: { type: 'string' },
      'base-url': { type: 'string' },
      easy: { type: 'boolean' },
      only: { type: 'string' },
      limit: { type: 'string' },
      gap: { type: 'string', default: '0' },
      out: { type: 'string' },
      show: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (o.help) return console.log(HELP);
  const d = PROVIDERS[o.provider];
  if (!d) throw new Error(`Unknown provider "${o.provider}". Try --help.`);
  const live = o.provider !== 'demo';
  const cfg = { provider: o.provider, baseUrl: o['base-url'] || d.baseUrl, model: o.model || d.model, apiKey: '' };
  if (live) {
    if (!/^https?:\/\/\S+$/i.test(cfg.baseUrl)) throw new Error('A live run needs --base-url https://...');
    if (!cfg.model) throw new Error('A live run needs --model.');
    if (!d.noKey) {
      cfg.apiKey = (process.env.PIXPAW_EVAL_KEY || '').trim();
      if (!cfg.apiKey) throw new Error('Set PIXPAW_EVAL_KEY to the provider key first.');
    }
  }

  const ids = o.only?.split(',').map((s) => s.trim());
  let cases = CASES.filter((c) => (!o.easy || c.easy) && (!ids || ids.includes(c.id)));
  if (o.limit) cases = cases.slice(0, Math.max(0, parseInt(o.limit, 10) || 0));
  if (!cases.length) throw new Error('No prompts match.');
  const host = live ? new URL(cfg.baseUrl).host : 'none';
  console.log(
    live
      ? `live: ${cases.length} prompts, up to ${cases.length * 2} requests to ${host} (${cfg.model}), one at a time`
      : `offline: ${cases.length} prompts against the demo answers (no network)`,
  );

  const chat = live ? streamChat : demoChat;
  const results = [];
  for (const [i, c] of cases.entries()) {
    if (i && live && +o.gap > 0) await sleep(+o.gap * 1000);
    let r;
    try {
      r = await runCase(c, { chat, cfg });
    } catch (e) {
      r = { id: c.id, ask: c.ask, error: redact(e.message || e, cfg.apiKey).slice(0, 300) };
    }
    results.push(r);
    const mark = r.error ? 'ERR ' : r.problems.length ? 'MISS' : 'ok  ';
    console.log(
      `${mark} ${c.id.padEnd(17)} ${r.error || [r.pet && `"${r.pet.text}"`, ...r.problems].filter(Boolean).join(' | ')}`,
    );
    if (o.show && !r.error && r.problems.length) console.log(r.source.replace(/^/gm, '      ') + '\n');
    // a refused key or a rate limit won't get better by asking again
    if (r.error && /\b(401|403|429)\b|quota/i.test(r.error)) {
      console.log('stopping: the provider refused the key or hit a limit');
      break;
    }
  }

  const s = summary(results);
  console.log('\nsummary');
  for (const [k, v] of Object.entries(s)) console.log(`  ${k.padEnd(20)} ${v}`);
  if (o.out) {
    const report = { provider: cfg.provider, model: cfg.model, host, at: new Date().toISOString(), summary: s, results };
    fs.writeFileSync(o.out, redact(JSON.stringify(report, null, 2), cfg.apiKey));
    console.log(`\nwrote ${o.out}`);
  }
  return s;
}

if (require.main === module)
  main(process.argv.slice(2)).catch((e) => {
    console.error(String(e.message || e));
    process.exitCode = 1;
  });

module.exports = { runCase, grade, summary, redact, main, demoChat };
