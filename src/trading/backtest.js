// Event-driven daily backtester. One position at a time per strategy.
// Entry: decided at bar i close, filled at bar i+1 open (+ slippage).
// Exits, in priority order inside a bar: stop (assumed first if both touched), target,
// then rule exit or max-hold decided at close and filled at next open.

import { STRATEGIES, FILTERS } from './strategies.js';

/**
 * @param bars   daily bars
 * @param genome {strategy, params}
 * @param opts   {from, to, costs:{commissionPerTradePct, slippagePct, financingPctPerDay}}
 * @returns trades [{entryDate, exitDate, side, entry, exit, ret, bars, reason}]
 */
export function backtest(bars, genome, opts = {}) {
  const strat = STRATEGIES[genome.strategy];
  const p = genome.params;
  const from = Math.max(opts.from ?? 0, 1);
  const to = Math.min(opts.to ?? bars.length, bars.length);
  const slip = opts.costs?.slippagePct ?? 0.0003;
  const comm = opts.costs?.commissionPerTradePct ?? 0.0002;
  // CFD overnight financing, charged per calendar night held (about 1.4 nights per trading day)
  const fin = opts.costs?.financingPctPerDay ?? 0;
  const filters = (p.filters || []).map((f) => FILTERS[f]).filter(Boolean);
  const trades = [];
  let pos = null;
  let pendingEntry = null;
  let pendingExit = false;

  for (let i = from; i < to; i++) {
    const b = bars[i];
    // 1. fills at the open
    if (pendingExit && pos) {
      close(i, b.open, 'rule');
      pendingExit = false;
    }
    if (pendingEntry && !pos) {
      const e = pendingEntry;
      const fill = b.open * (1 + e.side * slip);
      // gap through the stop: skip the trade (would be filled at a worse price than planned risk)
      if (e.stop != null && (e.side > 0 ? b.open <= e.stop : b.open >= e.stop)) {
        pendingEntry = null;
      } else {
        pos = { side: e.side, entry: fill, stop: e.stop, target: e.target, i0: i, entryDate: b.date };
        pendingEntry = null;
      }
    }
    // 2. intrabar stop / target
    if (pos) {
      const hitStop = pos.stop != null && (pos.side > 0 ? b.low <= pos.stop : b.high >= pos.stop);
      const hitTarget = pos.target != null && (pos.side > 0 ? b.high >= pos.target : b.low <= pos.target);
      if (hitStop) {
        const px = pos.side > 0 ? Math.min(pos.stop, b.open) : Math.max(pos.stop, b.open);
        close(i, px, 'stop');
      } else if (hitTarget) {
        const px = pos.side > 0 ? Math.max(pos.target, b.open) : Math.min(pos.target, b.open);
        close(i, px, 'target');
      }
    }
    if (i === to - 1) { if (pos) close(i, b.close, 'end'); break; }
    // 3. decisions at the close
    if (pos) {
      const held = i - pos.i0 + 1;
      if (strat.exit(bars, i, pos, p) || (p.maxHold && held >= p.maxHold)) pendingExit = true;
    } else {
      const sig = strat.entry(bars, i, p);
      if (sig && filters.every((f) => f.allow(bars, i, sig.side))) pendingEntry = sig;
    }
  }
  return trades;

  function close(i, price, reason) {
    const exit = price * (1 - pos.side * slip);
    const held = i - pos.i0 + 1;
    const nights = held > 1 ? (held - 1) * 1.4 : 0;
    const ret = pos.side * (exit - pos.entry) / pos.entry - 2 * comm - fin * nights;
    const risk = pos.stop != null ? Math.abs(pos.entry - pos.stop) / pos.entry : null;
    trades.push({
      entryDate: pos.entryDate, exitDate: bars[i].date, side: pos.side,
      entry: +pos.entry.toFixed(4), exit: +exit.toFixed(4), ret, r: risk ? ret / risk : null,
      bars: i - pos.i0 + 1, reason, risk,
    });
    pos = null;
  }
}

/** Index of the first bar on or after a date. */
export function indexOfDate(bars, date) {
  const i = bars.findIndex((b) => b.date >= date);
  return i < 0 ? bars.length : i;
}
