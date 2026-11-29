// Key vault. Agents never receive a key: only the gateway can borrow one for the length of a single call.
// Keys come from environment variables MB_KEY_<SERVICE> (e.g. MB_KEY_ANTHROPIC) or secrets.local.json,
// which is git-ignored and never served over HTTP.

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { registerSecretValue } from './redact.js';

export const SERVICES = [
  { id: 'anthropic', label: 'Claude API (agents)', usedBy: ['all departments'] },
  { id: 'broker', label: 'Broker API (FP Markets cTrader)', usedBy: ['wall-street'] },
  { id: 'meta_ads', label: 'Meta Ads', usedBy: ['ads'] },
  { id: 'tiktok_ads', label: 'TikTok Ads', usedBy: ['ads'] },
  { id: 'shopify', label: 'Shopify (client stores)', usedBy: ['ads', 'analytics'] },
  { id: 'stripe', label: 'Stripe (retainers)', usedBy: ['analytics', 'sales'] },
  { id: 'kdp', label: 'Amazon KDP (no API: computer use in a sandbox)', usedBy: ['creative', 'analytics'] },
  { id: 'etsy', label: 'Etsy', usedBy: ['social', 'analytics'] },
  { id: 'gumroad', label: 'Gumroad', usedBy: ['analytics'] },
  { id: 'pinterest', label: 'Pinterest', usedBy: ['social'] },
  { id: 'youtube', label: 'YouTube', usedBy: ['social'] },
  { id: 'email', label: 'Email provider (newsletter)', usedBy: ['email'] },
  { id: 'affiliate', label: 'Amazon Associates / Impact', usedBy: ['analytics'] },
  { id: 'image_gen', label: 'Image / video generation', usedBy: ['creative'] },
];

export function createVault(rootDir) {
  const file = path.join(rootDir, 'secrets.local.json');
  const keys = new Map();
  let fileMode = null;
  if (existsSync(file)) {
    fileMode = (statSync(file).mode & 0o777).toString(8);
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) keys.set(k, v);
  }
  for (const s of SERVICES) {
    const env = process.env[`MB_KEY_${s.id.toUpperCase()}`];
    if (env) keys.set(s.id, env);
  }
  for (const v of keys.values()) registerSecretValue(v);
  const lastUsed = new Map();

  return {
    /** Public status only: never the value. */
    status: () => SERVICES.map((s) => ({ ...s, connected: keys.has(s.id), lastUsed: lastUsed.get(s.id) ?? null })),
    has: (id) => keys.has(id),
    fileMode,
    /** Only the gateway calls this. The key lives inside fn's scope for one call. */
    borrow(id, fn) {
      if (!keys.has(id)) throw new Error(`No key for ${id} in the vault`);
      lastUsed.set(id, new Date().toISOString());
      return fn(keys.get(id));
    },
  };
}
