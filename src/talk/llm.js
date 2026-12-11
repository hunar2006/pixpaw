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
  },
  // Google's free tier: a key from aistudio.google.com, no card
  gemini: {
    label: 'Gemini (free key)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-3.5-flash',
  },
  // GLM 5.3 Flash: cheap and fast; it can reason, so thinking is turned off for a quick, clean stream
  nebius: {
    label: 'Nebius Token Factory',
    baseUrl: 'https://api.tokenfactory.nebius.com/v1',
    model: 'zai-org/GLM-5.3-Flash',
    extra: { reasoning_effort: 'none' },
  },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
  ollama: { label: 'Ollama (local, offline)', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b', noKey: true },
  custom: { label: 'Custom (OpenAI compatible)', baseUrl: '', model: '' },
  demo: { label: 'Demo answers (no key)', baseUrl: '', model: '', noKey: true },
};

// Models wrap code in fences or think out loud first; keep only the OpenUI Lang. Safe on partial text:
// an unclosed <think> hides everything after it, and a half typed fence line is dropped.
function cleanOpenUI(text) {
  let t = text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '');
  // inside a fence: keep only what's in it (chatter after the closing fence is dropped)
  const fenced = t.match(/```[^\n]*\n([\s\S]*?)(?:\n```|$)/);
  if (fenced) t = fenced[1].replace(/(^|\n)`{1,3}[^\n]*$/, '$1');
  else t = t.replace(/(^|\n)`{1,3}[a-zA-Z-]*$/, '$1');
  // start at the first statement, root or not (some models define parts before root)
  const start = t.search(/^\s*[a-zA-Z_]\w*\s*=\s*[A-Z]\w*\(/m);
  return (start > 0 ? t.slice(start) : t).replace(/^\s+/, '');
}

// Split an SSE byte stream into the text deltas of a chat completion. Returns the leftover partial line.
function readSSE(buffer, onDelta) {
  const lines = buffer.split('\n');
  const rest = lines.pop();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') continue;
    let j;
    try {
      j = JSON.parse(data);
    } catch {
      continue; // keep-alive or a provider comment
    }
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error).slice(0, 200)); // mid-stream provider error
    const d = j.choices?.[0]?.delta?.content;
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
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.3, max_tokens: 2000, ...PROVIDERS[provider]?.extra }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText}: ${body.slice(0, 300)}`);
  }
  const decoder = new TextDecoder();
  let buf = '',
    full = '';
  if (!/event-stream/.test(res.headers.get('content-type') || '')) {
    // a server that ignored stream: true and sent one JSON answer
    const j = await res.json().catch(() => null);
    const text = j?.choices?.[0]?.message?.content || '';
    if (!text) throw new Error('The server sent an empty answer.');
    onText(text);
    return text;
  }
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
  if (!source.trim()) problems.push('The answer was empty.');
  else if (!result.root) problems.push('There was no `root = Stack(...)` statement.');
  for (const e of result.meta.errors.slice(0, 6)) problems.push(`${e.statementId ? e.statementId + ': ' : ''}${e.message}`);
  for (const name of result.meta.unresolved.slice(0, 4)) problems.push(`\`${name}\` is used but never defined.`);
  if (!problems.length) return null;
  return [
    'Your openui-lang had problems, so parts of it could not be shown:',
    ...problems.map((p) => `- ${p}`),
    'Rewrite the whole program with these fixed. Arguments are positional, in the order of the signatures. Use only the listed components. Output only openui-lang.',
  ].join('\n');
}

module.exports = { PROVIDERS, cleanOpenUI, readSSE, streamChat, repairNote };
