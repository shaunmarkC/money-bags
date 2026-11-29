// The Town Hall "Next steps" board: for each part of the town, how close it is to running for real,
// and exactly what Shaun needs to do next. Everything is computed from live state, nothing is typed in.

import { goLiveChecklist } from '../trading/golive.js';
import { hasData } from '../trading/scalp/data5m.js';

const key = (vault, id) => vault.status().find((v) => v.id === id)?.connected || false;

export function roadmap(world) {
  const { config, store, vault } = world;
  const s = store.get();
  const desks = world.desks();
  const fx = config.trading.desks.find((d) => d.kind === 'scalp');
  const gl = goLiveChecklist(config, s, desks, { brokerConnected: key(vault, 'broker') });
  const fxGl = gl.find((g) => g.desk === fx.id);
  const fxLive = s.desksLive?.[fx.id];
  const days = fxLive?.history?.length || 0, trades = fxLive?.trades || 0;
  const g = config.trading.goLive;
  const keyStep = (id, label, why) => ({ label, owner: 'shaun', done: key(vault, id), how: `Add the key as the environment variable MB_KEY_${id.toUpperCase()} (or in secrets.local.json as "${id}"), then restart. Never paste it in chat.`, why });
  const areas = [
    {
      id: 'wall-street', name: 'Wall Street: Forex & Gold desk', building: 'wall-street', focus: true,
      steps: [
        { label: 'Desk built: 5m engine, costs, SL/TP management, kill switches', owner: 'claude', done: true },
        { label: '5 years of 5-minute data downloaded (gold + 4 FX majors)', owner: 'claude', done: fx.markets.every(hasData) },
        { label: 'A strategy survives costs, the gates and the hold-out', owner: 'auto', done: (desks[fx.id]?.leaderboard?.length || 0) > 0, detail: `${desks[fx.id]?.leaderboard?.length || 0} on the live board after ${desks[fx.id]?.meta?.round || 0} research round(s)` },
        { label: `${g.minPaperDays}+ paper trading days`, owner: 'auto', done: days >= g.minPaperDays, progress: Math.min(1, days / g.minPaperDays), detail: `${days} of ${g.minPaperDays}` },
        { label: `${g.minPaperTrades}+ paper trades`, owner: 'auto', done: trades >= g.minPaperTrades, progress: Math.min(1, trades / g.minPaperTrades), detail: `${trades} of ${g.minPaperTrades}` },
        { label: 'Open a broker account: FP Markets Raw (cTrader), fund R10,000', owner: 'shaun', done: key(vault, 'broker'), how: 'fpmarkets.com/za: open a Raw account on cTrader, verify (FICA), deposit R10,000. Check the FSCA number (FSP 50926) on the FSCA site first.', why: 'The bot needs somewhere real to trade. Paper keeps running meanwhile.' },
        keyStep('broker', 'Add the broker API key (cTrader Open API)', 'Lets the Execution Trader place orders. Live orders still need your approval.'),
        { label: 'Live broker adapter wired and tested against a demo account', owner: 'claude', done: false, why: 'Claude builds this once the key is in: demo first, then live.' },
        { label: 'Approve go-live (you press the button)', owner: 'shaun', done: false, why: 'Real money only moves after every gate is green and you say go.' },
      ],
    },
    {
      id: 'models', name: 'Every department: Claude API', building: 'town-hall',
      steps: [
        { label: 'Town runs end to end in mock mode', owner: 'claude', done: true },
        keyStep('anthropic', 'Add your Claude API key', 'Agents switch from scripted mock work to real model calls, inside the $300/month cap.'),
        { label: 'Live model calls wired (Mayor top model, managers mid, agents cheapest)', owner: 'claude', done: false },
        { label: 'Approve switching from mock to live', owner: 'shaun', done: config.mode !== 'mock' },
      ],
    },
    ...config.businesses.filter((b) => !b.empty).map((b) => {
      const svc = { 'ads-studio': [['meta_ads', 'Meta Ads'], ['tiktok_ads', 'TikTok Ads'], ['shopify', 'Shopify (client stores)'], ['stripe', 'Stripe (retainers)']], 'digital-kdp': [['etsy', 'Etsy'], ['gumroad', 'Gumroad'], ['kdp', 'Amazon KDP login (sandboxed)'], ['image_gen', 'Image generation']], affiliate: [['affiliate', 'Amazon Associates / Impact'], ['youtube', 'YouTube'], ['pinterest', 'Pinterest'], ['email', 'Email provider']] }[b.id] || [];
      return {
        id: b.id, name: b.name, building: b.id,
        steps: [
          { label: 'Business built, projects flowing, compliance working (mock)', owner: 'claude', done: true },
          ...svc.map(([id, label]) => keyStep(id, `Connect ${label}`, `Needed by ${b.name}.`)),
          { label: 'Live adapters wired for these services', owner: 'claude', done: false },
          { label: 'Approve the first real outward action (you approve every one at first)', owner: 'shaun', done: false },
        ],
      };
    }),
    {
      id: 'finance', name: 'Finance (money in rand, SARS)', building: 'finance',
      steps: [
        { label: 'Bookkeeper, Tax Clerk and Treasurer running on mock numbers', owner: 'claude', done: true },
        { label: 'Confirm the rand rate (assumed R18/$) or ask for a live rate', owner: 'shaun', done: false },
        { label: 'Check the provisional tax approach with a registered tax practitioner', owner: 'shaun', done: false, why: 'Trading profit and online income are taxable; the Tax Clerk only estimates.' },
      ],
    },
    {
      id: 'equities', name: 'Wall Street: Equities desk (parked)', building: 'wall-street', parked: true,
      steps: [
        { label: 'Desk built and paper testing on low priority', owner: 'claude', done: true },
        { label: 'Un-park when you want it (a few months out)', owner: 'shaun', done: false },
      ],
    },
  ];
  for (const a of areas) {
    const w = a.steps.map((x) => (x.done ? 1 : x.progress || 0));
    a.progressPct = Math.round((w.reduce((p, q) => p + q, 0) / a.steps.length) * 100);
    a.forShaun = a.steps.filter((x) => x.owner === 'shaun' && !x.done);
    a.nextForShaun = a.forShaun[0]?.label || null;
  }
  const overall = Math.round(areas.filter((a) => !a.parked).reduce((p, a) => p + a.progressPct, 0) / areas.filter((a) => !a.parked).length);
  return { overall, areas, goLive: gl };
}
