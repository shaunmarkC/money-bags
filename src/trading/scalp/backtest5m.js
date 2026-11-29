// Bar-by-bar backtest for 5-minute rule cards, with the costs a small retail account really pays:
//  - longs buy at the ask (bid + the real spread of that bar) and sell at the bid; shorts the other way
//  - broker commission per lot per side (raw-spread account)
//  - slippage on every stop and time exit
//  - if a bar touches both the stop and the target, the STOP is assumed to fill first (conservative)
// Results are in R (multiples of the planned risk), so sizing is applied later, in rand.

import { INSTRUMENTS, ATR, EMA } from './data5m.js';
import { STRATS5 } from './strategies5m.js';

const EOD = 20 * 60 + 50;      // last bar of the day starts 20:50 UTC (22:50 SAST): flat after it
const LAST_ENTRY = 20 * 60;    // no new entries after 20:00 UTC

export function costPx(symbol, costs, price) {
  const inst = INSTRUMENTS[symbol];
  const perUnit = (costs.commUsdPerLotSide || 0) / inst.lot; // USD per unit per side
  return { comm: inst.quote === 'USD' ? perUnit : perUnit * price, slip: (costs.slipPips || 0) * inst.pip, spreadMult: costs.spreadMult || 1, minSpread: (costs.minSpreadPips || 0) * inst.pip };
}

export function backtest5m(d, g, { from = 0, to = d.n, costs = {} } = {}) {
  const S = STRATS5[g.strategy], p = g.params;
  const atr = ATR(d);
  const htf = p.htf > 0 ? EMA(d, p.htf) : null;
  const trades = [];
  const c0 = costPx(d.symbol, costs, d.c[from] || d.c[0]);
  const spr = (i) => Math.max(d.sp[i] * c0.spreadMult, c0.minSpread);
  let pos = null, day = -1, todays = 0;
  const start = Math.max(from, 300), end = Math.min(to, d.n);
  const close = (i, px, reason) => {
    const comm = d.symbol === 'USDJPY' ? c0.comm / (d.c[from] || 1) * px : c0.comm;
    const pnl = pos.side * (px - pos.entry) - 2 * comm;
    trades.push({ i0: pos.i0, i1: i, t0: d.t[pos.i0], t1: d.t[i], day: d.day[i], side: pos.side, entry: pos.entry, exit: px, stop0: pos.stop0, tp: pos.tp, risk: pos.risk, R: pnl / pos.risk, reason, bars: i - pos.i0 + 1 });
    pos = null;
  };
  for (let i = start; i < end; i++) {
    if (d.day[i] !== day) { day = d.day[i]; todays = 0; }
    if (pos) {
      const s = spr(i);
      if (pos.side > 0) {
        if (d.o[i] <= pos.stop) close(i, d.o[i] - c0.slip, pos.moved ? 'trail/BE stop' : 'stop loss');
        else if (d.o[i] >= pos.tp) close(i, d.o[i], 'take profit');
        else if (d.l[i] <= pos.stop) close(i, pos.stop - c0.slip, pos.moved ? 'trail/BE stop' : 'stop loss');
        else if (d.h[i] >= pos.tp) close(i, pos.tp, 'take profit');
      } else {
        if (d.o[i] + s >= pos.stop) close(i, d.o[i] + s + c0.slip, pos.moved ? 'trail/BE stop' : 'stop loss');
        else if (d.o[i] + s <= pos.tp) close(i, d.o[i] + s, 'take profit');
        else if (d.h[i] + s >= pos.stop) close(i, pos.stop + c0.slip, pos.moved ? 'trail/BE stop' : 'stop loss');
        else if (d.l[i] + s <= pos.tp) close(i, pos.tp, 'take profit');
      }
      if (pos) {
        const mark = pos.side > 0 ? d.c[i] : d.c[i] + s;
        const lastOfDay = d.min[i] >= EOD || i + 1 >= d.n || d.day[i + 1] !== d.day[i];
        if (i - pos.i0 + 1 >= p.maxBars) close(i, mark - pos.side * c0.slip, 'time stop');
        else if (lastOfDay) close(i, mark - pos.side * c0.slip, 'end of day');
        else {
          const profitR = pos.side * (mark - pos.entry) / pos.risk;
          if (p.beR > 0 && !pos.be && profitR >= p.beR) { pos.be = true; pos.moved = true; pos.stop = pos.side > 0 ? Math.max(pos.stop, pos.entry) : Math.min(pos.stop, pos.entry); }
          if (pos.be && p.trailAtr > 0 && !Number.isNaN(atr[i])) {
            const t = mark - pos.side * p.trailAtr * atr[i];
            pos.stop = pos.side > 0 ? Math.max(pos.stop, t) : Math.min(pos.stop, t);
          }
        }
      }
      if (pos) continue;
    }
    if (i + 1 >= end || todays >= p.maxPerDay || d.min[i] >= LAST_ENTRY || d.day[i + 1] !== d.day[i]) continue;
    const sig = S.signal(d, i, p);
    if (!sig) continue;
    if (htf && !(sig.side > 0 ? d.c[i] > htf[i] : d.c[i] < htf[i])) continue;
    const s1 = spr(i + 1);
    const entry = sig.side > 0 ? d.o[i + 1] + s1 : d.o[i + 1];
    const risk = sig.side * (entry - sig.stop);
    if (!(risk > 3 * s1) || !(risk > 0)) continue; // stop must sit beyond the spread noise
    pos = { i0: i + 1, side: sig.side, entry, stop: sig.stop, stop0: sig.stop, risk, tp: entry + sig.side * p.tpR * risk, be: false, moved: false };
    todays++;
  }
  if (pos) close(end - 1, pos.side > 0 ? d.c[end - 1] : d.c[end - 1] + spr(end - 1), 'end of data');
  return trades;
}

/** Trade statistics in R. `years` lets us express returns per year. */
export function metricsR(trades, years = 1) {
  const n = trades.length;
  if (!n) return { trades: 0, winRate: 0, expR: 0, sumR: 0, pf: 0, sd: 0, tstat: 0, maxDdR: 0, rPerYear: 0, tradesPerWeek: 0, avgBars: 0 };
  let sum = 0, sq = 0, wins = 0, gw = 0, gl = 0, eq = 0, peak = 0, dd = 0, bars = 0;
  for (const t of trades) {
    sum += t.R; sq += t.R * t.R; bars += t.bars;
    if (t.R > 0) { wins++; gw += t.R; } else gl -= t.R;
    eq += t.R; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq);
  }
  const mean = sum / n, sd = Math.sqrt(Math.max(1e-12, sq / n - mean * mean));
  return { trades: n, winRate: wins / n, expR: mean, sumR: sum, pf: gl > 0 ? gw / gl : gw > 0 ? 99 : 0, sd, tstat: (mean / sd) * Math.sqrt(n), maxDdR: dd, rPerYear: sum / years, tradesPerWeek: n / (years * 52), avgBars: bars / n };
}

/** Fitness for evolution: statistical edge (t-stat) scaled up for return per year, penalised for deep R drawdowns. */
export function fitness5(m, minTrades = 60) {
  if (m.trades < 10) return -5;
  const conf = Math.min(1, m.trades / minTrades);
  const ddPen = m.maxDdR > 25 ? (m.maxDdR - 25) / 25 : 0;
  return (m.tstat + Math.sign(m.rPerYear) * Math.sqrt(Math.abs(m.rPerYear)) * 0.5) * conf - ddPen;
}

/** Sum of R per UTC day, on a given list of days: the desk's daily return at "1% risk per trade" is 0.01 x this. */
export function dailyR(trades, days) {
  const m = new Map();
  for (const t of trades) m.set(t.day, (m.get(t.day) || 0) + t.R);
  return days.map((dd) => m.get(dd) || 0);
}
