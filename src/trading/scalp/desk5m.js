// The Forex & Gold desk end to end: research round -> leaderboard -> paper account in rand ->
// risk-level projections -> sizing table. Sizing is per trade: a stop-out loses the level's risk %
// of equity, rounded DOWN to 0.01 lots, so a R10,000 account behaves like a R10,000 account.

import { load5m, indexAt, INSTRUMENTS, dateOf } from './data5m.js';
import { backtest5m, dailyR } from './backtest5m.js';
import { runRound5, emptyMemory, SPLITS, POD } from './lab5m.js';
import { projectStreams } from '../risk.js';
import { deskEquity } from '../sizing.js';

export const levelsOf = (desk) => desk.riskLevels;
export const riskPctFor = (desk, level) => desk.riskLevels.find((l) => l.level === level)?.riskPct ?? 1;

/** Rand value of a 1.0 price move per unit (USD-quoted: the rand rate; JPY-quoted: rand rate / price). */
export const zarPerPx = (symbol, price, usdzar) => (INSTRUMENTS[symbol].quote === 'USD' ? usdzar : usdzar / price);
export const notionalZar = (symbol, units, price, usdzar) => (symbol === 'USDJPY' ? units * usdzar : units * price * usdzar);

/** Size one trade: units after rounding to 0.01 lot, the rand actually at risk, and whether it can be taken. */
export function sizeTrade(desk, symbol, equity, riskPct, riskPx, price, usdzar) {
  const inst = INSTRUMENTS[symbol];
  const stepUnits = inst.lot * (desk.lot?.step ?? 0.01);
  const target = equity * riskPct / 100;
  const perUnit = riskPx * zarPerPx(symbol, price, usdzar);
  let units = Math.floor(target / perUnit / stepUnits) * stepUnits;
  let note = null;
  if (units === 0) {
    if (stepUnits * perUnit <= 1.5 * target) { units = stepUnits; note = 'rounded up to the 0.01 lot minimum'; }
    else return { units: 0, lots: 0, riskZar: 0, target, tradable: false, note: `0.01 lot would risk R${Math.round(stepUnits * perUnit)}, over 1.5x the R${Math.round(target)} target` };
  }
  const maxUnits = Math.floor((desk.limits.maxLeverage * equity) / notionalZar(symbol, 1, price, usdzar) / stepUnits) * stepUnits;
  if (units > maxUnits) { units = maxUnits; note = `capped at 1:${desk.limits.maxLeverage} exposure`; }
  if (units <= 0) return { units: 0, lots: 0, riskZar: 0, target, tradable: false, note: 'exposure cap' };
  return { units, lots: +(units / inst.lot).toFixed(2), riskZar: units * perUnit, target, tradable: true, note };
}

/** Every trade of a set of strategies over a period, tagged and sorted by entry time. */
export function tradesOf(desk, strategies, fromDate, toDate) {
  const out = [];
  for (const c of strategies) {
    const d = load5m(c.symbol);
    const from = indexAt(d, fromDate), to = toDate ? indexAt(d, toDate) : d.n;
    for (const t of backtest5m(d, c, { from, to, costs: desk.costs })) out.push({ ...t, strategy: c.id, name: c.name, symbol: c.symbol });
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

/** Replay trades on a rand account with the desk's limits. Returns the paper account. */
export function replay(config, desk, trades, { level, equity0 = deskEquity(config, desk.id), fromDate, toDate } = {}) {
  const usdzar = config.currency?.usdzar ?? 18;
  level ??= desk.defaultLevel;
  const riskPct = riskPctFor(desk, level);
  const L = desk.limits;
  let equity = equity0, peak = equity0, maxDD = 0, killed = null, untradable = 0, breaches = 0, skippedDaily = 0, skippedOpen = 0;
  const open = []; // exits pending: {t1, pnl}
  const daily = new Map();
  const fills = [];
  let day = -1, dayStart = equity0, dayLocked = false;
  const settle = (until) => {
    open.sort((a, b) => a.t1 - b.t1);
    while (open.length && open[0].t1 <= until) {
      const x = open.shift();
      equity += x.pnl;
      peak = Math.max(peak, equity);
      maxDD = Math.max(maxDD, 1 - equity / peak);
      daily.set(x.day, equity);
      if (!killed && 1 - equity / peak >= L.maxDrawdownKillPct / 100) killed = new Date(x.t1 * 1000).toISOString().slice(0, 10);
    }
  };
  for (const t of trades) {
    settle(t.t0);
    if (killed) break;
    const tday = Math.floor(t.t0 / 86400);
    if (tday !== day) { if (dayLocked) breaches++; day = tday; dayStart = equity; dayLocked = false; }
    if (equity <= dayStart * (1 - L.dailyLossLimitPct / 100)) { dayLocked = true; skippedDaily++; continue; }
    if (open.length >= L.maxOpenTrades) { skippedOpen++; continue; }
    const sz = sizeTrade(desk, t.symbol, equity, riskPct, t.risk, t.entry, usdzar);
    if (!sz.tradable) { untradable++; continue; }
    const pnl = t.R * sz.riskZar;
    open.push({ t1: t.t1, pnl, day: t.day });
    fills.push({ time: new Date(t.t0 * 1000).toISOString().slice(0, 16).replace('T', ' '), exitTime: new Date(t.t1 * 1000).toISOString().slice(11, 16), strategy: t.strategy, name: t.name, symbol: t.symbol, side: t.side > 0 ? 'long' : 'short', lots: sz.lots, entry: t.entry, stop: t.stop0, tp: t.tp, exit: t.exit, R: +t.R.toFixed(2), pnlZar: +pnl.toFixed(2), riskZar: +sz.riskZar.toFixed(2), reason: t.reason, minutes: t.bars * 5, note: sz.note });
  }
  settle(Infinity);
  // daily curve on the trading calendar of the first market
  const d = load5m(desk.markets[0]);
  const from = fromDate ? indexAt(d, fromDate) : 0, to = toDate ? indexAt(d, toDate) : d.n;
  const curve = [];
  let last = equity0, prevDay = -1;
  for (let i = from; i < to; i++) {
    if (d.day[i] === prevDay) continue;
    prevDay = d.day[i];
    if (daily.has(d.day[i])) last = daily.get(d.day[i]);
    curve.push({ date: dateOf(d, i), equity: +last.toFixed(2) });
  }
  const wins = fills.filter((f) => f.pnlZar > 0).length;
  return {
    account: `PAPER-${desk.id.toUpperCase()} (virtual, sized like the real R10k)`,
    currency: 'ZAR', level, riskPct,
    startingEquity: equity0, equity: +equity.toFixed(2), pnlZar: +(equity - equity0).toFixed(2), returnPct: +((equity / equity0 - 1) * 100).toFixed(2),
    maxDrawdownPct: +(maxDD * 100).toFixed(2), killedOn: killed, dailyLossBreaches: breaches, skippedDailyLimit: skippedDaily, skippedMaxOpen: skippedOpen, untradableTrades: untradable,
    tradesCount: fills.length, winRate: fills.length ? +(wins / fills.length).toFixed(3) : 0,
    exitDates: fills.map((f) => f.time.slice(0, 10)).sort(),
    curve,
    fills: fills.slice(-80).reverse(),
    strategiesLive: [...new Set(trades.map((t) => t.strategy))],
    openPositions: [],
  };
}

/** Run (or reuse) a research round and build the desk result the dashboard and sim use. */
export function runScalpDesk(config, desk, { level, memory = emptyMemory(), lab = null, onProgress } = {}) {
  level ??= desk.defaultLevel;
  const r = lab || runRound5(config, memory, { onProgress });
  return buildScalpResult(config, desk, r, level);
}

export function buildScalpResult(config, desk, r, level) {
  level ??= desk.defaultLevel;
  const live = r.leaderboard.filter((c) => c.promotable);
  const equity = deskEquity(config, desk.id);
  const usdzar = config.currency?.usdzar ?? 18;
  // projections: out-of-sample + hold-out trades only (evolution never fitted on them)
  const projTrades = tradesOf(desk, live, SPLITS.oos);
  const d0 = load5m(desk.markets[0]);
  const days = [];
  for (let i = indexAt(d0, SPLITS.oos), prev = -1; i < d0.n; i++) if (d0.day[i] !== prev) { prev = d0.day[i]; days.push(d0.day[i]); }
  const rets = dailyR(projTrades, days);
  const projections = desk.riskLevels.map((lv) => {
    const feas = projTrades.length ? projTrades.filter((t) => sizeTrade(desk, t.symbol, equity, lv.riskPct, t.risk, t.entry, usdzar).tradable).length / projTrades.length : 0;
    const p = live.length ? projectStreams([{ rets, weight: (lv.riskPct / 100) * feas }], { startingEquity: equity, killPct: desk.limits.maxDrawdownKillPct, dailyLossPct: desk.limits.dailyLossLimitPct, block: 5 }) : null;
    return { ...lv, leverage: lv.riskPct, ...(p || {}), tradableSharePct: Math.round(feas * 100), tradable: feas > 0.5, positionZar: Math.round(equity * lv.riskPct / 100), targetZar: Math.round(equity * lv.riskPct / 100), equity };
  });
  // sizing: what a typical trade looks like per market at each level
  const sizing = desk.riskLevels.map((lv) => {
    const per = desk.markets.map((sym) => {
      const ts = projTrades.filter((t) => t.symbol === sym);
      if (!ts.length) return { symbol: sym, none: true };
      const med = ts.map((t) => t.risk).sort((a, b) => a - b)[Math.floor(ts.length / 2)];
      const price = ts.at(-1).entry;
      const sz = sizeTrade(desk, sym, equity, lv.riskPct, med, price, usdzar);
      return { symbol: sym, stopPips: +(med / INSTRUMENTS[sym].pip).toFixed(1), lots: sz.lots, riskZar: Math.round(sz.riskZar), tradable: sz.tradable, note: sz.note };
    });
    return { level: lv.level, riskPct: lv.riskPct, targetZar: Math.round(equity * lv.riskPct / 100), positionZar: Math.round(equity * lv.riskPct / 100), tradable: per.some((x) => x.tradable) || !live.length, per };
  });
  const hoTrades = tradesOf(desk, live, SPLITS.holdout);
  const paper = replay(config, desk, hoTrades, { level, equity0: equity, fromDate: SPLITS.holdout });
  return {
    kind: 'scalp',
    desk: { id: desk.id, name: desk.name, short: desk.short, color: desk.color, markets: desk.markets, costs: desk.costs, instrument: desk.instrument, timeframe: desk.timeframe, limits: desk.limits, riskLevels: desk.riskLevels, lot: desk.lot },
    meta: r.meta, leaderboard: r.leaderboard, candidates: r.candidates.slice(0, 80), log: r.log,
    lab: { round: r.meta.round, genomes: r.genomes.length, variantsTested: r.meta.variantsTested },
    equityZar: equity,
    series: { days, rets, n: live.length, unit: 'R per day at 1R' },
    paper, projections, sizing,
  };
}
