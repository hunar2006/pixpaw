// Saving and testing go through the same checks. Editing a host must never forward
// an existing credential to the new destination.
const { PROVIDERS } = require('./llm');

function resolveConfig(input, saved, getKey) {
  const provider = input?.provider;
  if (typeof provider !== 'string' || !Object.hasOwn(PROVIDERS, provider)) return { error: 'Pick a provider.' };
  const d = PROVIDERS[provider];
  const baseUrl = provider === 'demo' ? '' : (String(input.baseUrl || '').trim() || d.baseUrl).replace(/\/+$/, '');
  const model = provider === 'demo' ? '' : String(input.model || '').trim() || d.model;
  if (provider !== 'demo') {
    let url;
    try {
      url = new URL(baseUrl);
    } catch {
      return { error: 'Enter a valid base URL.' };
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      return { error: 'Use an http or https base URL without credentials or a query.' };
    if (!model) return { error: 'Type a model name.' };
  }
  const reuse = provider === saved.talkProvider && baseUrl === (saved.talkBaseUrl || d.baseUrl).replace(/\/+$/, '');
  const apiKey = d.noKey ? '' : String(input.apiKey || '').trim() || (reuse ? getKey() : '');
  if (!d.noKey && !apiKey) return { error: 'Paste your API key for this address.' };
  return { provider, baseUrl, model, apiKey };
}

module.exports = { resolveConfig };
