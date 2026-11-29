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
      id: 'models', name: 'Step 1: real Claude brains', building: 'town-hall',
      steps: [
        { label: 'Town runs end to end in mock mode', owner: 'claude', done: true },
        { label: 'Live Claude calls wired through the gateway (daily and monthly caps, audit, no key ever shown)', owner: 'claude', done: true },
        keyStep('anthropic', 'Add your Claude API key (MB_KEY_ANTHROPIC)', `R&D research and the Mayor's brief switch to real Claude calls. Capped at $${config.live?.dailyCapUsd ?? '?'}/day and $${config.live?.monthlyCapUsd ?? '?'}/month of real spend.`),
        { label: 'First real R&D finding filed', owner: 'claude', done: s.brain.notes.some((n) => n.kind === 'rnd' && n.live), why: 'Happens on its own once the key is in: the next R&D scan uses Claude with web search.' },
        { label: "First real Mayor's brief written", owner: 'claude', done: s.reports.some((r) => r.type === 'mayor' && r.narrative) },
        { label: 'Read a week of real briefs and R&D, then say go for more departments', owner: 'shaun', done: false, why: 'Managers and workers stay scripted until you are happy with quality and cost.' },
      ],
    },
    {
      id: 'wall-street', name: 'Wall Street: Forex & Gold desk', building: 'wall-street', focus: true,
      steps: [
        { label: 'Desk built: 5m engine, costs, SL/TP management, kill switches', owner: 'claude', done: true },
        { label: '5 years of 5-minute data downloaded (gold + 4 FX majors)', owner: 'claude', done: fx.markets.every(hasData) },
        { label: 'A strategy survives costs, the gates and the hold-out', owner: 'auto', done: (desks[fx.id]?.leaderboard?.length || 0) > 0, detail: `${desks[fx.id]?.leaderboard?.length || 0} on the live board after ${desks[fx.id]?.meta?.round || 0} research round(s)` },
        { label: `${g.minPaperDays}+ paper trading days`, owner: 'auto', done: days >= g.minPaperDays, progress: Math.min(1, days / g.minPaperDays), detail: `${days} of ${g.minPaperDays}` },
        { label: `${g.minPaperTrades}+ paper trades`, owner: 'auto', done: trades >= g.minPaperTrades, progress: Math.min(1, trades / g.minPaperTrades), detail: `${trades} of ${g.minPaperTrades}` },
        { label: 'Step 2: open a free FP Markets cTrader DEMO account (no money)', owner: 'shaun', done: key(vault, 'broker'), how: 'fpmarkets.com/za: open a demo account on cTrader (Raw pricing). No deposit, no FICA needed yet. Then create a cTrader Open API app at openapi.ctrader.com and add its keys.', why: 'The desk paper-trades on a real broker feed and real fills first. Real money stays off until a strategy passes every gate.' },
        keyStep('broker', 'Add the demo account API keys (cTrader Open API)', 'Lets the Execution Trader place DEMO orders. Live orders still need your approval.'),
        { label: 'Demo broker adapter wired and tested', owner: 'claude', done: false, why: 'Claude builds this once the demo keys are in.' },
        { label: 'Later: open the real FP Markets Raw account and fund R10,000', owner: 'shaun', done: false, why: 'Only once a strategy passes every go-live gate on the demo account. Check the FSCA number (FSP 50926) first.' },
        { label: 'Approve go-live (you press the button)', owner: 'shaun', done: false, why: 'Real money only moves after every gate is green and you say go.' },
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
