import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadBars } from '../src/trading/data.js';
import { backtest } from '../src/trading/backtest.js';
import { ACTIVE_STRATEGIES } from '../src/trading/strategies.js';
import { project } from '../src/trading/risk.js';
import { rngFrom } from '../src/trading/evolution.js';

const config = JSON.parse(readFileSync(new URL('../config/world.json', import.meta.url)));

test('no look-ahead: scrambling the future never changes trades that closed before it', () => {
  for (const sym of ['SPY', 'EURUSD', 'XAUUSD']) {
    const bars = loadBars(sym);
    const k = Math.floor(bars.length * 0.6);
    const rng = rngFrom(1);
    const scrambled = bars.map((b, i) => (i <= k ? { ...b } : { ...b, open: b.open * (0.9 + rng() * 0.2), high: b.high * 1.15, low: b.low * 0.85, close: b.close * (0.9 + rng() * 0.2) }));
    for (const s of ACTIVE_STRATEGIES) {
      const g = { strategy: s.id, params: { ...s.defaults, allowShort: true } };
      const before = (t) => t.exitDate < bars[k].date;
      const a = backtest(bars, g, { from: 200, to: bars.length }).filter(before);
      const b = backtest(scrambled, g, { from: 200, to: bars.length }).filter(before);
      assert.deepEqual(b, a, `${s.id} on ${sym} peeked at the future`);
    }
  }
});

test('every desk market has clean daily data', () => {
  for (const d of config.trading.desks) for (const m of d.markets) {
    const bars = loadBars(m);
    assert.ok(bars.length > 2000, `${m} too short`);
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      assert.ok(b.date > bars[i - 1].date, `${m} dates out of order at ${b.date}`);
      assert.ok(b.low > 0 && b.low <= Math.min(b.open, b.close) && b.high >= Math.max(b.open, b.close), `${m} bad bar ${b.date}`);
    }
  }
});

test('costs are charged on every trade', () => {
  const bars = loadBars('SPY');
  const g = { strategy: 'rsi2', params: { ...ACTIVE_STRATEGIES.find((s) => s.id === 'rsi2').defaults } };
  const free = backtest(bars, g, { costs: { commissionPerTradePct: 0, slippagePct: 0 } });
  const paid = backtest(bars, g, { costs: { commissionPerTradePct: 0.0002, slippagePct: 0.0003 } });
  assert.equal(free.length, paid.length);
  free.forEach((t, i) => assert.ok(paid[i].ret < t.ret));
});

test('risk projections: more leverage widens the range and raises the kill chance', () => {
  const rng = rngFrom(3);
  const rets = Array.from({ length: 1000 }, () => (rng() - 0.48) * 0.01);
  const levels = [0.25, 1, 3, 6].map((leverage) => project(rets, { leverage, runs: 600 }));
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i].good > levels[i - 1].good, 'good year should grow with leverage');
    assert.ok(levels[i].bad <= levels[i - 1].bad, 'bad year should get worse with leverage');
    assert.ok(levels[i].chanceKillSwitchPct >= levels[i - 1].chanceKillSwitchPct);
  }
  // the kill switch caps the loss near the 10% limit
  assert.ok(levels[3].bad > -10000 * 0.2);
});

import { sizePositions } from '../src/trading/sizing.js';

test('real R10k sizing: rounds down to broker steps and refuses positions below the minimum', () => {
  const eq = { ...config.trading.desks.find((d) => d.id === 'equities'), minPositionZar: 1800, sizeStepZar: 1800 };
  const small = sizePositions(config, eq, 2, 0.25, 5000); // R625 target, below a R1,800 minimum
  assert.equal(small.tradable, false);
  assert.equal(small.position, 0);
  const ok = sizePositions(config, eq, 1, 1, 5000);
  assert.ok(ok.tradable && ok.position % eq.sizeStepZar === 0 && ok.position <= ok.target);
});

test('overnight financing is charged for every night a position is held', () => {
  const bars = loadBars('QQQ');
  const g = { strategy: 'ibs', params: { ...ACTIVE_STRATEGIES.find((s) => s.id === 'ibs').defaults } };
  const free = backtest(bars, g, { costs: { commissionPerTradePct: 0, slippagePct: 0 } });
  const fin = backtest(bars, g, { costs: { commissionPerTradePct: 0, slippagePct: 0, financingPctPerDay: 0.0002 } });
  free.forEach((t, i) => (t.bars > 1 ? assert.ok(fin[i].ret < t.ret) : assert.equal(fin[i].ret, t.ret)));
});
