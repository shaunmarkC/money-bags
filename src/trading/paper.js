// Paper trading on a real-sized account: replay a desk's leaderboard on the hold-out period as if it
// were live, in rand. Each day every position is re-sized from current equity and rounded to the
// broker's minimum size and step, so a small account behaves like a small account.
// Risk limits mirror prop-firm rules: a daily loss limit and a drawdown kill.

import { loadBars } from './data.js';
import { backtest, indexOfDate } from './backtest.js';
import { dailySeries } from './fitness.js';
import { sliceFor, sizePositions, deskEquity } from './sizing.js';

export { sliceFor };

/** Per-strategy daily return series (return on the position's own capital) on the union calendar. */
export function strategySeries(strategies, fromDate, costs) {
  const per = [];
  const all = new Set();
  const tradesOut = [];
  for (const c of strategies) {
    const bars = loadBars(c.symbol);
    const from = indexOfDate(bars, fromDate);
    const trades = backtest(bars, c, { from, to: bars.length, costs });
    const dates = bars.slice(from).map((b) => b.date);
    const s = dailySeries(trades, dates);
    per.push({ id: c.id, map: new Map(dates.map((d, i) => [d, s[i]])), trades });
    dates.forEach((d) => all.add(d));
    for (const t of trades) tradesOut.push({ ...t, strategy: c.id, symbol: c.symbol });
  }
  const dates = [...all].sort();
  return { dates, series: per.map((p) => ({ id: p.id, rets: dates.map((d) => p.map.get(d) || 0), trades: p.trades })), trades: tradesOut };
}

/** Desk daily returns at a fixed weight per strategy (used for research and projections). */
export function portfolioDaily(config, strategies, fromDate, costs, weight = sliceFor(config, strategies.length)) {
  const { dates, series, trades } = strategySeries(strategies, fromDate, costs);
  return { dates, rets: dates.map((_, i) => series.reduce((a, s) => a + s.rets[i] * weight, 0)), series, trades };
}

export function runPaper(config, desk, leaderboard, holdoutStart, leverage = 1) {
  const p = config.trading.paper;
  const live = leaderboard.filter((c) => c.promotable);
  const { dates, series, trades } = strategySeries(live, holdoutStart, desk.costs);
  const start = deskEquity(config, desk.id);
  const minFee = desk.costs?.minFeeZar || 0;

  let equity = start, peak = equity, killed = null, breaches = 0, maxDD = 0, untradableDays = 0;
  const curve = [];
  dates.forEach((d, i) => {
    if (!killed) {
      const sz = sizePositions(config, desk, live.length, leverage, equity);
      if (!sz.tradable && live.length) untradableDays++;
      let pnl = 0;
      for (const s of series) pnl += s.rets[i] * sz.position;
      // fixed per-trade fees (some brokers charge a minimum): charged on entry and exit days
      if (minFee && sz.tradable) for (const s of series) for (const t of s.trades) { if (t.entryDate === d) pnl -= minFee; if (t.exitDate === d) pnl -= minFee; }
      const r = Math.max(-1, pnl / equity);
      equity *= 1 + r;
      if (r < -p.dailyLossLimitPct / 100) breaches++;
      peak = Math.max(peak, equity);
      maxDD = Math.max(maxDD, 1 - equity / peak);
      if (1 - equity / peak > p.maxDrawdownKillPct / 100) killed = d;
    }
    curve.push({ date: d, equity: +equity.toFixed(2) });
  });

  const sz0 = sizePositions(config, desk, live.length, leverage, start);
  const side = (t) => (t.side > 0 ? 'long' : 'short');
  return {
    account: `PAPER-${desk.id.toUpperCase()} (virtual, sized like real money)`,
    currency: 'ZAR',
    leverage,
    startingEquity: start,
    equity: +equity.toFixed(2),
    pnlZar: +(equity - start).toFixed(2),
    returnPct: +((equity / start - 1) * 100).toFixed(2),
    maxDrawdownPct: +(maxDD * 100).toFixed(2),
    dailyLossBreaches: breaches,
    killedOn: killed,
    untradableDays,
    positionZar: sz0.position, targetZar: sz0.target, tradable: sz0.tradable || !live.length,
    strategiesLive: live.map((c) => c.id),
    tradesCount: trades.length,
    exitDates: trades.map((t) => t.exitDate).sort(),
    curve,
    fills: trades
      .map((t) => ({ date: t.exitDate, strategy: t.strategy, symbol: t.symbol, side: side(t), entry: t.entry, exit: t.exit, retPct: +(t.ret * 100).toFixed(2), pnlZar: +(t.ret * sz0.position).toFixed(2), reason: t.reason }))
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .slice(0, 60),
    openPositions: trades.filter((t) => t.reason === 'end').map((t) => ({ strategy: t.strategy, symbol: t.symbol, side: side(t), since: t.entryDate, entry: t.entry, markPct: +(t.ret * 100).toFixed(2), sizeZar: sz0.position })),
  };
}
