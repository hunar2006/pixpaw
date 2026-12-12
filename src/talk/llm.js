// Streaming chat completions from any OpenAI compatible endpoint (OpenUI Cloud, Gemini, Nebius Token
// Factory, OpenAI, OpenRouter, a local Ollama), plus a demo provider that needs no key.
const { demoAnswer } = require('./demo');

const PROVIDERS = {
  // OpenUI's own gateway: it reads our component library from the config block and checks the
  // streamed OpenUI Lang against it. Free Gemini model; key from the OpenUI dashboard.
  openui: {
    label: 'OpenUI Cloud (free Gemini)',
    baseUrl: 'https://api.thesys.dev/v1',
    model: 'google/gemini-3.5-flash-free',
    cloud: true,
    vision: true,
  },
  // Google's free tier: a key from aistudio.google.com, no card
  gemini: {
    label: 'Gemini (free key)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-3.5-flash',
    vision: true,
  },
  // GLM 5.3 Flash: cheap and fast; it can reason, so thinking is turned off for a quick, clean stream
  nebius: {
    label: 'Nebius Token Factory',
    baseUrl: 'https://api.tokenfactory.nebius.com/v1',
    model: 'zai-org/GLM-5.3-Flash',
    extra: { reasoning_effort: 'none' },
  },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', vision: true },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini', vision: true },
  ollama: { label: 'Ollama (local, offline)', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b', noKey: true },
  custom: { label: 'Custom (OpenAI compatible)', baseUrl: '', model: '', vision: true }, // we can't know; try
  demo: { label: 'Demo answers (no key)', baseUrl: '', model: '', noKey: true },
};

// Models wrap code in fences or think out loud first; keep only the OpenUI Lang. Safe on partial text:
// an unclosed <think> hides everything after it, and a half typed fence line is dropped.
function cleanOpenUI(text) {
  // OpenUI Cloud puts ]]>openui:... marker lines in its stream; they aren't part of the program
  let t = text
    .replace(/\r\n?/g, '\n')
    .replace(/<(?:think|thinking|thought)(?:\s[^>]*)?>[\s\S]*?(?:<\/(?:think|thinking|thought)>|$)/gi, '')
    .replace(/^([\s\S]*?)<\/(?:think|thinking|thought)>\s*/i, (m, before, offset, full) =>
      !/\S/.test(full.slice(offset + m.length)) && /^\s*root\s*=/m.test(before) ? before : '',
    )
    .replace(/^\]{1,2}>openui:.*$\n?/gm, '')
    .replace(/(^|\n)\]{1,2}>[^\n]*$/, '$1');
  // inside a fence: keep only what's in it (chatter after the closing fence is dropped)
  const fences = [...t.matchAll(/(?:^|\n)[ \t]*```[^\n]*\n([\s\S]*?)(?:\n[ \t]*```[ \t]*(?=\n|$)|```[ \t]*$|$)/g)];
  if (fences.length) {
    const picked = fences.find((m) => /\b[a-zA-Z_]\w*\s*=/.test(m[1])) || fences[0];
    t = picked[1].replace(/(^|\n)[ \t]*`{1,3}[^\n]*$/, '$1').replace(/`{3}[ \t]*$/, '');
  } else t = t.replace(/(^|\n)[ \t]*`{1,3}[a-zA-Z0-9_-]*$/, '$1');
  // start at the first statement, root or not (some models define parts or data before root)
  const start = t.search(/^\s*(?:(?:const|let|var)\s+)?[a-zA-Z_]\w*\s*=\s*(?:[A-Z]\w*\(|[[{"'])/m);
  return (start > 0 ? t.slice(start) : t).replace(/^\s+/, '');
}

// Models forget the root, use a non-Stack root, or define a part (often the buttons) and never put it in the tree,
// and the parser then silently drops it. On the finished answer: give a missing or non-Stack root a Stack of the
// loose component parts, and add loose parts to the end of a root Stack (a loose Pet goes first). Returns the
// source as is when nothing needs fixing.
function fixRoot(src) {
  const lines = src.split('\n');
  const defs = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*([a-zA-Z_]\w*)\s*=\s*(.*)$/);
    if (m) {
      cur = { name: m[1], line: i, rhs: m[2] };
      defs.push(cur);
    } else if (cur) cur.rhs += '\n' + lines[i];
  }
  if (!defs.length) return src;
  const stripStrings = (s) => s.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
  const used = new Set();
  for (const d of defs) for (const w of stripStrings(d.rhs).match(/\b[a-zA-Z_]\w*\b/g) || []) used.add(w);
  const byName = new Map(defs.map((d) => [d.name, d]));
  const isComp = (d) => /^\s*[A-Z]\w*\s*\(/.test(d.rhs);
  const isPet = (name) => /^\s*Pet\s*\(/.test(byName.get(name)?.rhs || '');
  const petFirst = (names) => {
    const pets = names.filter(isPet);
    return [...pets, ...names.filter((n) => !pets.includes(n))];
  };
  const loose = [...new Set(defs.filter((d) => d.name !== 'root' && isComp(d) && !used.has(d.name)).map((d) => d.name))];
  const rootDef = byName.get('root');
  if (!rootDef) {
    if (!loose.length) return src;
    return [`root = Stack([${petFirst(loose).join(', ')}])`, ...lines].join('\n');
  }
  if (!/^\s*Stack\s*\(/.test(rootDef.rhs)) {
    if (!isComp(rootDef)) return src;
    let alias = '_root';
    while (byName.has(alias)) alias += '_';
    lines[rootDef.line] = lines[rootDef.line].replace(/^(\s*)root(\s*=)/, `$1${alias}$2`);
    return [`root = Stack([${petFirst([...loose, alias]).join(', ')}])`, ...lines].join('\n');
  }
  if (!loose.length) return src;
  const add = petFirst(loose);
  const pets = add.filter(isPet);
  const rest = add.filter((n) => !pets.includes(n));
  const m = lines[rootDef.line].match(/^(\s*root\s*=\s*Stack\(\[)(.*)(\]\)\s*)$/);
  if (m) {
    const existing = m[2].trim();
    const kids = [...pets, ...(existing ? [existing] : []), ...rest];
    lines[rootDef.line] = `${m[1]}${kids.join(', ')}${m[3]}`;
    return lines.join('\n');
  }
  const nextLine = defs.find((d) => d.line > rootDef.line)?.line ?? lines.length;
  for (let i = nextLine - 1; i > rootDef.line; i--) {
    if (/^\s*\]\)\s*$/.test(lines[i])) {
      if (pets.length) lines[rootDef.line] = lines[rootDef.line].replace(/(\[\s*)$/, `$1\n  ${pets.join(', ')},`);
      if (rest.length) {
        const prev = i - 1;
        if (prev > rootDef.line && lines[prev].trim() && !/[,[]\s*$/.test(lines[prev])) lines[prev] += ',';
        lines.splice(i, 0, ...rest.map((n) => `  ${n},`));
      }
      return lines.join('\n');
    }
  }
  return src;
}

const ENUMS = {
  mood: new Set(['happy', 'excited', 'sad', 'sleepy', 'playful', 'proud', 'curious']),
  move: new Set(['wave', 'smile', 'play', 'cry', 'sit', 'sleep', 'knock']),
  hat: new Set(['party', 'crown', 'santa', 'wizard', 'bow', 'flower', 'none']),
  tone: new Set(['plain', 'info', 'good', 'warn']),
  color: new Set(['yellow', 'pink', 'blue', 'green']),
  variant: new Set(['primary', 'secondary']),
};

const lowerEnum = (set) => (all, pre, val) => (set.has(val.toLowerCase()) ? `${pre}"${val.toLowerCase()}"` : all);

// Quote bare numeric cells inside Table(..., [[...]]) rows so number cells do not fail string validation.
function quoteTableNumbers(src) {
  let out = '',
    i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const m = src.slice(i).match(ch === '"' ? /^"(?:[^"\\]|\\.)*"?/ : /^'(?:[^'\\]|\\.)*'?/);
      out += m[0];
      i += m[0].length;
      continue;
    }
    if ((i === 0 || !/\w/.test(src[i - 1])) && src.startsWith('Table(', i)) {
      let depth = 0,
        end = i + 5;
      for (let j = i + 5; j < src.length; j++) {
        const c = src[j];
        if (c === '"' || c === "'") {
          const m = src.slice(j).match(c === '"' ? /^"(?:[^"\\]|\\.)*"?/ : /^'(?:[^'\\]|\\.)*'?/);
          j += m[0].length - 1;
          continue;
        }
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) {
            end = j + 1;
            break;
          }
        }
      }
      if (end > i + 5) {
        const call = src.slice(i, end);
        // find the comma separating columns and rows at top level inside Table(...)
        let br = 0,
          par = 0,
          split = -1;
        for (let j = 6; j < call.length - 1; j++) {
          const c = call[j];
          if (c === '"' || c === "'") {
            const m = call.slice(j).match(c === '"' ? /^"(?:[^"\\]|\\.)*"?/ : /^'(?:[^'\\]|\\.)*'?/);
            j += m[0].length - 1;
            continue;
          }
          if (c === '[') br++;
          else if (c === ']') br = Math.max(0, br - 1);
          else if (c === '(') par++;
          else if (c === ')') par = Math.max(0, par - 1);
          else if (c === ',' && br === 0 && par === 0) {
            split = j;
            break;
          }
        }
        if (split > 0) {
          const rows = call.slice(split + 1);
          let fixedRows = '';
          for (let j = 0; j < rows.length; j++) {
            const c = rows[j];
            if (c === '"' || c === "'") {
              const m = rows.slice(j).match(c === '"' ? /^"(?:[^"\\]|\\.)*"?/ : /^'(?:[^'\\]|\\.)*'?/);
              fixedRows += m[0];
              j += m[0].length - 1;
              continue;
            }
            const num = rows.slice(j).match(/^(-?\d+(?:\.\d+)?)(?=\s*[,\]])/);
            if (num && (j === 0 || /[\s,[]/.test(rows[j - 1]))) {
              fixedRows += `"${num[1]}"`;
              j += num[1].length - 1;
              continue;
            }
            fixedRows += c;
          }
          out += call.slice(0, split + 1) + fixedRows;
          i = end;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

// Another common slip: named arguments, Pet(text: "hi", mood: "happy"), missing @ on actions, JS const/let
// prefixes, or scalar type/case slips like Timer("25") or Stat("Days", 14). Arguments are positional and
// models keep the signature order, so dropping the names is usually exactly right. Strings and { } objects
// (the context of @ToAssistant) are left alone.
function fixArgs(src) {
  let out = '',
    depth = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const m = src.slice(i).match(ch === '"' ? /^"(?:[^"\\]|\\.)*"?/ : /^'(?:[^'\\]|\\.)*'?/);
      out += m[0];
      i += m[0].length - 1;
      continue;
    }
    if (i === 0 || src[i - 1] === '\n') {
      const decl = src.slice(i).match(/^([ \t]*)(?:const|let|var)\s+(?=[a-zA-Z_]\w*\s*=)/);
      if (decl) {
        out += decl[1];
        i += decl[0].length - 1;
        continue;
      }
    }
    if (ch === '{') depth++;
    if (ch === '}') depth = Math.max(0, depth - 1);
    if (!depth && (ch === '(' || ch === ',')) {
      const m = src.slice(i + 1).match(/^(\s*)[a-zA-Z_]\w*\s*:(?!:)\s*/);
      if (m) {
        out += ch + m[1];
        i += m[0].length;
        continue;
      }
    }
    if (!depth && (i === 0 || !/[@\w]/.test(src[i - 1]))) {
      const act = src.slice(i).match(/^(ToAssistant|OpenUrl|PetDo)\(/);
      if (act) {
        out += '@' + act[0];
        i += act[0].length - 1;
        continue;
      }
    }
    out += ch;
  }
  return quoteTableNumbers(out)
    .replace(/\b(Timer|Reminder)\(\s*"(\d+(?:\.\d+)?)(?:\s*(?:min(?:ute)?s?|m))?"/g, '$1($2')
    .replace(/\b(Progress\(\s*"(?:[^"\\]|\\.)*"\s*,\s*)"(\d+(?:\.\d+)?)%?"/g, '$1$2')
    .replace(/\b(Guard\(\s*(?:\[[^\]]*\]|[a-zA-Z_]\w*)\s*,\s*)"(\d+(?:\.\d+)?)(?:\s*(?:min(?:ute)?s?|m))?"/g, '$1$2')
    .replace(
      /\b(List\(\s*(?:\[[^\]]*\]|[a-zA-Z_]\w*)\s*,\s*)"([Tt][Rr][Uu][Ee]|[Ff][Aa][Ll][Ss][Ee])"/g,
      (_, pre, b) => pre + b.toLowerCase(),
    )
    .replace(/\b(Stat\(\s*"(?:[^"\\]|\\.)*"\s*,\s*)(-?\d+(?:\.\d+)?)(?=\s*[,)])/g, '$1"$2"')
    .replace(/\b(Wear\(\s*)"([A-Za-z]+)"/g, lowerEnum(ENUMS.hat))
    .replace(/\b(Pet\(\s*"(?:[^"\\]|\\.)*"\s*,\s*)"([A-Za-z]+)"/g, lowerEnum(ENUMS.mood))
    .replace(/(@PetDo\(\s*)"([A-Za-z]+)"/g, lowerEnum(ENUMS.move))
    .replace(/\b(Sticky\(\s*"(?:[^"\\]|\\.)*"\s*,\s*)"([A-Za-z]+)"/g, lowerEnum(ENUMS.color))
    .replace(/\b(Card\(\s*(?:\[[^\]]*\]|[a-zA-Z_]\w*)\s*,\s*"(?:[^"\\]|\\.)*"\s*,\s*)"([A-Za-z]+)"/g, lowerEnum(ENUMS.tone))
    .replace(
      /\b(Button\(\s*"(?:[^"\\]|\\.)*"\s*,\s*(?:@[A-Z]\w*\([^)]*\)|Action\(\[[^\]]*\]\)|[a-zA-Z_]\w*)\s*,\s*)"([A-Za-z]+)"/g,
      lowerEnum(ENUMS.variant),
    );
}

function contentText(v) {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map((p) => (typeof p === 'string' ? p : p && typeof p.text === 'string' ? p.text : '')).join('');
  return '';
}

function streamError(j) {
  const err = j?.error ?? (j?.type === 'error' ? j : null);
  if (!err) return null;
  if (typeof err === 'string') return err;
  return err.message || JSON.stringify(err).slice(0, 200);
}

// Strict OpenAI-compatible gateways reject an empty assistant string on a repair turn after a blank reply.
function sanitizeMessages(messages) {
  return messages.map((m) =>
    m?.role === 'assistant' && typeof m.content === 'string' && !m.content.trim() ? { ...m, content: '(empty response)' } : m,
  );
}

// Split an SSE byte stream into the text deltas of a chat completion. Returns the leftover partial line.
function readSSE(buffer, onDelta) {
  const lines = buffer.split('\n');
  const rest = lines.pop();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    let j;
    try {
      j = JSON.parse(data);
    } catch {
      continue; // keep-alive or a provider comment
    }
    const err = streamError(j);
    if (err) throw new Error(err); // mid-stream provider error
    const choice = j.choices?.[0];
    const d = contentText(choice?.delta ? choice.delta.content : choice?.message?.content);
    if (d) onDelta(d);
  }
  return rest;
}

async function streamChat({ provider, baseUrl, apiKey, model, messages, signal, onText, timeoutMs = 45000 }) {
  if (provider === 'demo') return demoAnswer(messages, { signal, onText });
  // give up if the server goes quiet: no first byte or no new chunk for timeoutMs
  const quiet = new AbortController();
  let timer = setTimeout(() => quiet.abort(), timeoutMs);
  const poke = () => {
    clearTimeout(timer);
    timer = setTimeout(() => quiet.abort(), timeoutMs);
  };
  const both = AbortSignal.any([signal, quiet.signal].filter(Boolean));
  try {
    return await streamOpenAI({ provider, baseUrl, apiKey, model, messages, signal: both, onText, poke });
  } catch (e) {
    if (quiet.signal.aborted && !signal?.aborted) throw new Error('The model timed out. Try again?', { cause: e });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function streamOpenAI({ provider, baseUrl, apiKey, model, messages, signal, onText, poke }) {
  const url = baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model,
      messages: sanitizeMessages(messages),
      stream: true,
      temperature: 0.3,
      max_tokens: 2000,
      ...PROVIDERS[provider]?.extra,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText}: ${body.slice(0, 300)}`);
  }
  const decoder = new TextDecoder();
  let buf = '',
    full = '';
  if (!/event-stream/i.test(res.headers.get('content-type') || '')) {
    // a server that ignored stream: true and sent one JSON answer (or SSE without the header)
    const body = await res.text();
    let j = null;
    try {
      j = JSON.parse(body);
    } catch {
      /* not JSON */
    }
    if (j) {
      const err = streamError(j);
      if (err) throw new Error(err);
      if (Array.isArray(j.choices)) {
        const text = contentText(j.choices[0]?.message?.content);
        if (text) onText(text);
        return text;
      }
      throw new Error('The server did not return a chat completion.');
    }
    if (/^\s*data:/m.test(body)) {
      readSSE(body + '\n', (d) => {
        full += d;
        onText(full);
      });
      return full;
    }
    throw new Error(body.trim() ? 'The server did not return a chat completion.' : 'The server sent an empty answer.');
  }
  if (!res.body) return '';
  for await (const chunk of res.body) {
    poke();
    buf = readSSE(buf + decoder.decode(chunk, { stream: true }), (d) => {
      full += d;
      onText(full);
    });
  }
  readSSE(buf + decoder.decode() + '\n', (d) => {
    full += d;
    onText(full);
  });
  return full;
}

// After a finished answer: null if it parsed cleanly, else a message asking the model to fix it
function repairNote(source, result) {
  const problems = [];
  if (!source.trim()) problems.push('The answer was empty. Start immediately with `root = Stack([pet, ...])`.');
  else if (!result.root) problems.push('There was no `root = Stack(...)` statement.');
  else if (result.root.typeName !== 'Stack') problems.push(`\`root\` must be \`Stack([...])\`, not \`${result.root.typeName}\`.`);
  else if (!result.root.props?.children?.length) problems.push('`root = Stack([])` had no children.');
  for (const e of result.meta.errors.slice(0, 6)) problems.push(`${e.statementId ? e.statementId + ': ' : ''}${e.message}`);
  for (const name of result.meta.unresolved.slice(0, 4)) problems.push(`\`${name}\` is used but never defined.`);
  for (const name of (result.meta.orphaned || []).slice(0, 4))
    problems.push(`\`${name}\` was defined but never placed inside \`root\`.`);
  if (!problems.length) return null;
  return [
    'Your openui-lang had problems, so parts of it could not be shown:',
    ...problems.map((p) => `- ${p}`),
    'Rewrite the whole program with these fixed. Arguments are positional, in the order of the signatures. Use only the listed components. Output only openui-lang.',
  ].join('\n');
}

module.exports = {
  fixRoot,
  fixArgs,
  PROVIDERS,
  cleanOpenUI,
  readSSE,
  streamChat,
  repairNote,
};
