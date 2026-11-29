// Step 1 of going live: real Claude calls go through the gateway with caps, and nothing here touches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createVault } from '../src/security/vault.js';
import { createGateway } from '../src/security/gateway.js';
import { createStore } from '../src/core/store.js';
import { buildOrg } from '../src/business/org.js';
import { initialState } from '../src/core/world.js';
import { think, costOf } from '../src/brains/claude.js';
import { createBrains } from '../src/brains/jobs.js';

const config = JSON.parse(readFileSync(new URL('../config/world.json', import.meta.url)));
const FAKE_KEY = 'sk-ant-api03-THISISAFAKEKEYFORTESTS1234567890';

function setup({ withKey = true, adapter } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mb-brain-'));
  if (withKey) writeFileSync(path.join(dir, 'secrets.local.json'), JSON.stringify({ anthropic: FAKE_KEY }));
  const vault = createVault(dir);
  const store = createStore(path.join(dir, 'state'), initialState(config));
  const agents = buildOrg(config);
  const seen = [];
  const live = adapter || (async (args, key) => { seen.push({ args, keyOk: key === FAKE_KEY }); return { ok: true, text: 'IDEA: test\nWHY: because', model: args.model, costUsd: 0.05, sources: [] }; });
  const gateway = createGateway({ config, store, vault, agents, adapters: { 'live:brain.think': live } });
  return { store, vault, agents, gateway, seen };
}

const call = (extra = {}) => ({ agent: 'rnd-trading-r-d-forex-gold', tool: 'brain.think', args: { model: 'claude-sonnet-5-5', prompt: 'x', amountUsd: 0.1, ...extra } });

test('a live brain call borrows the key inside the gateway, records the real cost, and never shows the key', async () => {
  const { gateway, store, seen } = setup();
  const r = await gateway.callTool(call());
  assert.equal(r.status, 'ok');
  assert.ok(seen[0].keyOk, 'adapter got the key from the vault');
  assert.ok(!JSON.stringify(r).includes(FAKE_KEY) && !JSON.stringify(store.get()).includes(FAKE_KEY));
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(store.get().liveSpend[today], 0.05, 'real cost replaces the estimate');
  assert.equal(store.get().ledger.at(-1).mock, false);
});

test('no key: the call is denied, nothing is spent', async () => {
  const { gateway, store } = setup({ withKey: false });
  const r = await gateway.callTool(call());
  assert.equal(r.code, 'no_key');
  assert.equal(Object.keys(store.get().liveSpend || {}).length, 0);
});

test('daily and monthly live caps hold, and simulated mock spend never blocks a live call', async () => {
  const { gateway, store } = setup();
  const month = new Date().toISOString().slice(0, 7);
  store.update((s) => { s.spend[month] = { byBusiness: { shared: 9999 }, byCategory: { models: 9999 }, total: 9999 }; });
  assert.equal((await gateway.callTool(call())).status, 'ok', 'mock spend is ignored for live calls');
  const today = new Date().toISOString().slice(0, 10);
  store.update((s) => { s.liveSpend[today] = config.live.dailyCapUsd - 0.01; });
  assert.equal((await gateway.callTool(call())).code, 'daily_cap');
  store.update((s) => { s.liveSpend = { [`${month}-01`]: config.live.monthlyCapUsd, [today]: 0 }; });
  if (today !== `${month}-01`) assert.equal((await gateway.callTool(call())).code, 'budget');
});

test('agents without brain.think on their allowlist cannot make real calls; kill switch stops them too', async () => {
  const { gateway, store } = setup();
  assert.equal((await gateway.callTool({ ...call(), agent: 'ads-campaign-builder' })).code, 'not_allowlisted');
  store.update((s) => { s.killSwitches.global = 'pause'; });
  assert.equal((await gateway.callTool(call())).code, 'killswitch');
});

test('a failing live call is an audited error, not a crash', async () => {
  const { gateway, store } = setup({ adapter: async () => { throw new Error('Claude rejected the API key'); } });
  const r = await gateway.callTool(call());
  assert.equal(r.status, 'error');
  assert.equal(store.get().audit.at(-1).code, 'live_error');
});

test('think(): resumes a paused web-search turn, adds up cost, returns text and sources', async () => {
  const replies = [
    { model: 'claude-sonnet-5-5', stop_reason: 'pause_turn', content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }], usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 2 } } },
    { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'web_search_tool_result', content: [{ url: 'https://a.example', title: 'A' }] }, { type: 'text', text: 'IDEA: x' }], usage: { input_tokens: 2000, output_tokens: 200 } },
  ];
  const sent = [];
  const client = { beta: { messages: { create: async (req) => { sent.push(structuredClone(req)); return replies.shift(); } } } };
  const r = await think({ model: 'claude-sonnet-5-5', prompt: 'p', webSearch: 3 }, FAKE_KEY, { client });
  assert.equal(r.text, 'IDEA: x');
  assert.equal(r.sources[0].url, 'https://a.example');
  assert.equal(sent.length, 2);
  assert.equal(sent[1].messages.at(-1).role, 'assistant', 'paused content sent back to resume');
  assert.equal(sent[0].tools[0].type, 'web_search_20260209');
  assert.equal(sent[0].fallbacks, 'default');
  const expect = costOf('claude-sonnet-5-5', { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 2 } }) + costOf('claude-sonnet-5-5', { input_tokens: 2000, output_tokens: 200 });
  assert.ok(Math.abs(r.costUsd - expect) < 1e-6);
});

test('think(): a refusal comes back as not ok, with no text', async () => {
  const client = { beta: { messages: { create: async () => ({ model: 'claude-opus-5-5', stop_reason: 'refusal', content: [], usage: { input_tokens: 10, output_tokens: 0 } }) } } };
  const r = await think({ model: 'claude-opus-5-5', prompt: 'p' }, FAKE_KEY, { client });
  assert.equal(r.ok, false);
  assert.equal(r.refused, true);
});

test('brains: per-day quota, and MB_NO_LIVE switches everything off', async () => {
  const { gateway, store, vault } = setup();
  const brains = createBrains({ config, store, gateway, vault, cyber: { scoreContent: () => false } });
  const prev = process.env.MB_NO_LIVE;
  delete process.env.MB_NO_LIVE;
  try {
    assert.equal(brains.wants('mayor'), true);
    for (let i = 0; i < config.live.brains.mayor.perDay; i++) assert.ok((await brains.mayorBrief({ day: 1, urgent: [], reports: [] })).ok);
    assert.equal(brains.wants('mayor'), false, 'quota used');
    assert.equal(brains.status().jobs.find((j) => j.id === 'mayor').usedToday, config.live.brains.mayor.perDay);
    process.env.MB_NO_LIVE = '1';
    assert.equal(brains.wants('rnd'), false);
  } finally { if (prev === undefined) delete process.env.MB_NO_LIVE; else process.env.MB_NO_LIVE = prev; }
});
