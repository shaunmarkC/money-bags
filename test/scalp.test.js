import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load5m, indexAt } from '../src/trading/scalp/data5m.js';
import { backtest5m } from '../src/trading/scalp/backtest5m.js';
import { STRAT_LIST, defaultsOf } from '../src/trading/scalp/strategies5m.js';
import { runRound5, emptyMemory } from '../src/trading/scalp/lab5m.js';
import { sizeTrade, replay } from '../src/trading/scalp/desk5m.js';

const config = JSON.parse(readFileSync(new URL('../config/world.json', import.meta.url)));
const desk = config.trading.desks.find((d) => d.kind === 'scalp');

test('5m data: five years of real bars with spreads for every focus market', () => {
  for (const sym of desk.markets) {
    const d = load5m(sym);
    assert.ok(d.n > 300000, `${sym} has ${d.n} bars`);
    assert.ok(new Date(d.t[0] * 1000).toISOString() <= '2021-11-02', `${sym} starts late`);
    for (let i = 0; i < d.n; i += 997) { assert.ok(d.h[i] >= d.l[i] && d.sp[i] >= 0, `${sym} bad bar ${i}`); }
  }
});

test('5m no look-ahead: scrambling the future never changes trades that closed before it', () => {
  const d = load5m('XAUUSD');
  const from = indexAt(d, '2023-01-02'), cut = indexAt(d, '2023-03-01'), to = indexAt(d, '2023-04-01');
  const scr = { ...d, o: d.o.slice(), h: d.h.slice(), l: d.l.slice(), c: d.c.slice(), memo: new Map() };
  for (let i = cut; i < d.n; i++) { const f = 1 + Math.sin(i) * 0.03; scr.o[i] *= f; scr.c[i] *= f; scr.h[i] = Math.max(scr.o[i], scr.c[i]) * 1.01; scr.l[i] = Math.min(scr.o[i], scr.c[i]) * 0.99; }
  for (const s of STRAT_LIST) {
    const g = { strategy: s.id, params: defaultsOf(s.id) };
    const before = (t) => t.i1 < cut;
    assert.deepEqual(backtest5m(scr, g, { from, to }).filter(before), backtest5m(d, g, { from, to }).filter(before), `${s.id} peeked at the future`);
  }
});

test('5m costs: spread, commission and slippage always make a trade worse, never better', () => {
  const d = load5m('EURUSD');
  const g = { strategy: 'nyOrb', params: defaultsOf('nyOrb') };
  const from = indexAt(d, '2024-01-02'), to = indexAt(d, '2024-07-01');
  const free = backtest5m(d, g, { from, to, costs: { spreadMult: 1e-9 } });
  const paid = backtest5m(d, g, { from, to, costs: desk.costs });
  const mean = (a) => a.reduce((x, t) => x + t.R, 0) / a.length;
  assert.ok(free.length > 20 && paid.length > 20);
  assert.ok(mean(paid) < mean(free), 'costs should lower the average trade');
  for (const t of paid) { assert.ok(t.reason, 'every trade has an exit reason'); assert.ok(t.side * (t.tp - t.entry) > 0 && t.side * (t.entry - t.stop0) > 0, 'SL and TP on the right sides'); }
});

test('R10k sizing: 0.01 lot steps, risk never far above target, oversized trades skipped', () => {
  const s = sizeTrade(desk, 'EURUSD', 10000, 2, 0.0010, 1.10, 18); // 10 pip stop, R200 target
  assert.ok(s.tradable && Math.abs(s.units % 1000) < 1e-9 && s.riskZar <= 200 + 1e-9);
  const g = sizeTrade(desk, 'XAUUSD', 10000, 0.25, 15, 4000, 18); // $15 stop on gold at R25 target: 0.01 lot = R270
  assert.equal(g.tradable, false);
  const g2 = sizeTrade(desk, 'XAUUSD', 10000, 2, 10, 4000, 18); // R180 at 0.01 lot vs R200 target
  assert.ok(g2.tradable && g2.lots === 0.01);
});

test('paper replay obeys the daily loss limit and the drawdown kill switch', () => {
  const bad = Array.from({ length: 60 }, (_, k) => ({ t0: 1700000000 + k * 3600, t1: 1700000000 + k * 3600 + 600, day: Math.floor((1700000000 + k * 3600) / 86400), symbol: 'EURUSD', side: 1, entry: 1.1, exit: 1.09, stop0: 1.099, tp: 1.102, risk: 0.001, R: -1, bars: 2, strategy: 'x', name: 'x', reason: 'stop loss' }));
  const p = replay(config, desk, bad, { level: 8, equity0: 10000 });
  assert.ok(p.killedOn, 'kill switch should trigger');
  assert.ok(p.maxDrawdownPct < desk.limits.maxDrawdownKillPct + 6, `drawdown ${p.maxDrawdownPct}% ran far past the kill level`);
  assert.ok(p.skippedDailyLimit > 0, 'daily loss limit should stop trading for the day');
});

test('evolution round: every genome has a builder, the dead have a killer and a cause, and the pod learns', () => {
  const mem = emptyMemory();
  const r = runRound5({ ...config, trading: { ...config.trading, desks: config.trading.desks.map((d) => (d.kind === 'scalp' ? { ...d, evolution: { ...d.evolution, generations: 2, basePop: 4 } } : d)) } }, mem, { markets: ['EURUSD'], strategies: ['nyOrb', 'momentum'] });
  assert.ok(r.genomes.length >= 8);
  for (const g of r.genomes) {
    assert.ok(['ws-designer', 'ws-mutator', 'ws-tuner'].includes(g.builtBy), `no builder on ${g.id}`);
    if (g.status === 'died') assert.ok(g.killedBy && g.cause, `${g.id} died without a cause`);
  }
  assert.equal(mem.round, 1);
  assert.ok(Object.keys(mem.paramStats).length > 0, 'mutation scores were recorded');
  assert.ok(mem.agents['ws-mutator'].built + mem.agents['ws-tuner'].built > 0);
  assert.ok(mem.history.length === 1 && mem.families['nyOrb:EURUSD'].rounds === 1);
});
