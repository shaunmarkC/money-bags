// Real thinking for agents: one Claude API call, made only by the tool gateway with a key it borrows
// from the vault for that call. Agents never see the key, and nothing here logs it.
//
// Used for "brain.think" calls: R&D research (with web search) and the Mayor's daily brief.
// Everything else in the town stays mock until Shaun switches it on.

import Anthropic from '@anthropic-ai/sdk';

// List prices in USD per million tokens (Nov 2026). Check https://claude.com/pricing before trusting a bill.
export const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01 },
};
export const WEB_SEARCH_USD = 10 / 1000; // per search

/** What one response cost, from the usage the API reports. */
export function costOf(model, usage = {}) {
  const p = PRICES[model] || PRICES['claude-opus-5-5'];
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25;
  const usd = (inTok * p.in + (usage.cache_read_input_tokens || 0) * p.cacheRead + (usage.output_tokens || 0) * p.out) / 1e6
    + (usage.server_tool_use?.web_search_requests || 0) * WEB_SEARCH_USD;
  return +usd.toFixed(5);
}

/** A safe upper bound used for the budget check before the call goes out. */
export function estimateMax(model, { maxTokens = 4000, inputTokens = 6000, searches = 0 } = {}) {
  const p = PRICES[model] || PRICES['claude-opus-5-5'];
  // web search pulls pages into the context: budget ~8k input tokens per search
  return +(((inputTokens + searches * 8000) * p.in + maxTokens * p.out) / 1e6 + searches * WEB_SEARCH_USD).toFixed(4);
}

/** Opus 5.5 and Sonnet 5.5 can hand a declined request to another model server-side. */
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

/**
 * The live adapter for brain.think. args = { model, system, prompt, effort, maxTokens, webSearch }.
 * Returns { ok, text, model, costUsd, usage, stop } or throws a short error (no key, no request body).
 */
export async function think(args, key, { client } = {}) {
  const api = client || new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });
  const model = args.model || 'claude-opus-5-5';
  const tools = args.webSearch ? [{ type: 'web_search_20260209', name: 'web_search', max_uses: args.webSearch }] : undefined;
  const messages = [{ role: 'user', content: args.prompt }];
  const req = {
    model,
    max_tokens: args.maxTokens || 4000,
    system: args.system,
    output_config: { effort: args.effort || 'medium' },
    messages,
    ...(tools ? { tools } : {}),
    ...(FALLBACK_MODELS.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
  };

  let total = 0, res, usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: 0 } };
  // web search can pause a long turn; resume it (at most 3 times) by sending the paused content back
  for (let i = 0; i < 4; i++) {
    try {
      res = await api.beta.messages.create(req);
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new Error('Claude rejected the API key (check MB_KEY_ANTHROPIC)');
      if (e instanceof Anthropic.PermissionDeniedError) throw new Error('This API key is not allowed to use that model or tool');
      if (e instanceof Anthropic.RateLimitError) throw new Error('Claude rate limit hit; will retry next time');
      if (e instanceof Anthropic.BadRequestError) throw new Error(`Claude said the request was invalid: ${String(e.message).slice(0, 200)}`);
      if (e instanceof Anthropic.APIError) throw new Error(`Claude API error ${e.status ?? ''}`.trim());
      throw new Error('Could not reach the Claude API');
    }
    const u = res.usage || {};
    usage.input_tokens += u.input_tokens || 0;
    usage.output_tokens += u.output_tokens || 0;
    usage.cache_read_input_tokens += u.cache_read_input_tokens || 0;
    usage.server_tool_use.web_search_requests += u.server_tool_use?.web_search_requests || 0;
    total += costOf(res.model || model, u);
    if (res.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: res.content });
  }

  if (res.stop_reason === 'refusal') {
    return { ok: false, refused: true, model: res.model, costUsd: +total.toFixed(5), usage, stop: 'refusal', text: '' };
  }
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  const sources = [];
  for (const b of res.content) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.url) sources.push({ title: r.title, url: r.url });
  }
  return { ok: true, text, sources: sources.slice(0, 8), model: res.model || model, costUsd: +total.toFixed(5), usage, stop: res.stop_reason };
}
