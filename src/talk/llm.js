// Streaming chat completions from any OpenAI compatible endpoint (Nebius Token Factory, OpenAI,
// OpenRouter, a local Ollama), plus a demo provider that needs no key.
const { demoAnswer } = require('./demo');

const PROVIDERS = {
  nebius: {
    label: 'Nebius Token Factory',
    baseUrl: 'https://api.tokenfactory.nebius.com/v1',
    model: 'meta-llama/Llama-3.3-70B-Instruct',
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
  t = t.replace(/^\s*```[a-zA-Z-]*\s*$/gm, '').replace(/(^|\n)`{1,3}[a-zA-Z-]*$/, '$1');
  const start = t.search(/^\s*root\s*=/m);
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
    try {
      const d = JSON.parse(data).choices?.[0]?.delta?.content;
      if (d) onDelta(d);
    } catch {
      /* keep-alive or a provider comment */
    }
  }
  return rest;
}

async function streamChat({ provider, baseUrl, apiKey, model, messages, signal, onText }) {
  if (provider === 'demo') return demoAnswer(messages, { signal, onText });
  const url = baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.4, max_tokens: 1200 }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText}: ${body.slice(0, 300)}`);
  }
  const decoder = new TextDecoder();
  let buf = '',
    full = '';
  for await (const chunk of res.body) {
    buf = readSSE(buf + decoder.decode(chunk, { stream: true }), (d) => {
      full += d;
      onText(full);
    });
  }
  readSSE(buf + '\n', (d) => {
    full += d;
    onText(full);
  });
  return full;
}

module.exports = { PROVIDERS, cleanOpenUI, readSSE, streamChat };
