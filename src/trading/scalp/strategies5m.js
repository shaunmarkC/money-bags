// Short-term rule cards for the Forex & Gold desk (5-minute bars).
// Every card decides at the CLOSE of bar i and is filled at the OPEN of bar i+1, at the real ask/bid.
// Every trade has a hard stop loss and a take profit. Trade management ("working" the SL/TP):
// optional move to break-even at +beR, optional ATR trailing stop after that, a time stop, and
// everything is flat by 20:55 UTC (22:55 SAST) so no overnight swap is paid.

import { EMA, ATR, Z, RSI, BOX, PREV_DAY } from './data5m.js';

/** Parameters every card shares: the evolution can tune trade management on any of them. */
export const COMMON_SPACE = {
  tpR: [0.8, 4, 0.2],        // take profit as a multiple of the stop distance
  beR: [0, 2, 0.25],         // move the stop to break-even once price is this many R in profit (0 = off)
  trailAtr: [0, 4, 0.5],     // after break-even, trail the stop this many ATRs behind (0 = off)
  maxBars: [6, 72, 6],       // time stop, in 5-minute bars
  maxPerDay: [1, 4, 1],      // trades per day per strategy
};
/** Shared entry filter the Mutator can switch on: only trade with the higher-timeframe trend (EMA of N 5m bars; 288 = one day). */
export const FILTER_SPACE = { htf: [0, 576, 144] };
export const COMMON_DEFAULTS = { tpR: 2, beR: 1, trailAtr: 0, maxBars: 36, maxPerDay: 2, htf: 0 };

const inWindow = (d, i, fromH, toH) => { const m = d.min[i]; return m >= fromH * 60 && m < toH * 60; };

export const STRATS5 = {
  asiaBreakout: {
    id: 'asiaBreakout', name: 'London breakout of the Asian range', family: 'breakout',
    source: 'Classic session breakout: the Asian range (02:00 to 09:00 SAST) breaks when London opens',
    space: { boxEnd: [6, 8, 1], window: [2, 5, 1], bufAtr: [0, 1, 0.25], slAtr: [1, 6, 0.5], maxBoxAtr: [6, 20, 2] },
    defaults: { boxEnd: 7, window: 3, bufAtr: 0.25, slAtr: 2, maxBoxAtr: 12 },
    describe: (p) => `Box = high/low from 02:00 to ${String(p.boxEnd + 2).padStart(2, '0')}:00 SAST. Buy a close above the box (+${p.bufAtr} ATR), sell a close below, in the next ${p.window}h. Stop ${p.slAtr} ATR, target ${p.tpR}R`,
    signal(d, i, p) {
      if (!inWindow(d, i, p.boxEnd, p.boxEnd + p.window)) return null;
      const box = BOX(d, 0, p.boxEnd * 60), a = ATR(d)[i], hi = box.hi[i], lo = box.lo[i];
      if (Number.isNaN(hi) || Number.isNaN(a) || (hi - lo) > p.maxBoxAtr * a) return null;
      if (d.c[i] > hi + p.bufAtr * a && d.c[i - 1] <= hi + p.bufAtr * a) return { side: 1, stop: d.c[i] - p.slAtr * a };
      if (d.c[i] < lo - p.bufAtr * a && d.c[i - 1] >= lo - p.bufAtr * a) return { side: -1, stop: d.c[i] + p.slAtr * a };
      return null;
    },
  },

  asiaSweep: {
    id: 'asiaSweep', name: 'Asian range sweep and reclaim', family: 'liquidity',
    source: 'Liquidity sweep: London runs the stops above/below the Asian range, then price closes back inside',
    space: { boxEnd: [6, 8, 1], window: [2, 6, 1], bufAtr: [0, 1, 0.25], minSweepAtr: [0, 1, 0.25] },
    defaults: { boxEnd: 7, window: 4, bufAtr: 0.25, minSweepAtr: 0.25 },
    describe: (p) => `After the Asian range closes (${String(p.boxEnd + 2).padStart(2, '0')}:00 SAST), buy when a bar wicks ${p.minSweepAtr}+ ATR under the range low and closes back inside (sells mirrored). Stop just past the wick, target ${p.tpR}R`,
    signal(d, i, p) {
      if (!inWindow(d, i, p.boxEnd, p.boxEnd + p.window)) return null;
      const box = BOX(d, 0, p.boxEnd * 60), a = ATR(d)[i], hi = box.hi[i], lo = box.lo[i];
      if (Number.isNaN(hi) || Number.isNaN(a)) return null;
      if (d.l[i] < lo - p.minSweepAtr * a && d.c[i] > lo) return { side: 1, stop: d.l[i] - p.bufAtr * a };
      if (d.h[i] > hi + p.minSweepAtr * a && d.c[i] < hi) return { side: -1, stop: d.h[i] + p.bufAtr * a };
      return null;
    },
  },

  nyOrb: {
    id: 'nyOrb', name: 'New York opening range breakout', family: 'breakout',
    source: 'Opening range breakout on the US session open (15:30 SAST)',
    space: { orBars: [2, 6, 1], window: [1, 3, 0.5], bufAtr: [0, 0.75, 0.25], slAtr: [1, 6, 0.5] },
    defaults: { orBars: 3, window: 2, bufAtr: 0.25, slAtr: 1.5 },
    describe: (p) => `Range = first ${p.orBars * 5} minutes from 15:30 SAST. Buy a close above it, sell below, within ${p.window}h. Stop ${p.slAtr} ATR, target ${p.tpR}R`,
    signal(d, i, p) {
      const start = 13 * 60 + 30, end = start + p.orBars * 5;
      if (d.min[i] < end || d.min[i] >= start + p.window * 60) return null;
      const box = BOX(d, start, end), a = ATR(d)[i], hi = box.hi[i], lo = box.lo[i];
      if (Number.isNaN(hi) || Number.isNaN(a)) return null;
      if (d.c[i] > hi + p.bufAtr * a && d.c[i - 1] <= hi + p.bufAtr * a) return { side: 1, stop: d.c[i] - p.slAtr * a };
      if (d.c[i] < lo - p.bufAtr * a && d.c[i - 1] >= lo - p.bufAtr * a) return { side: -1, stop: d.c[i] + p.slAtr * a };
      return null;
    },
  },

  emaPullback: {
    id: 'emaPullback', name: 'Trend pullback to the fast EMA', family: 'trend',
    source: 'Trend-following scalp: trade with the 5m trend when price pulls back to the fast EMA and bounces',
    space: { fast: [10, 30, 5], slow: [40, 200, 20], slAtr: [1, 6, 0.5], from: [6, 13, 1], to: [10, 19, 1] },
    defaults: { fast: 20, slow: 100, slAtr: 1.5, from: 7, to: 17 },
    describe: (p) => `Trend = EMA${p.fast} above EMA${p.slow} (or below). Buy when price dips to EMA${p.fast} and closes back above it on a green bar (sells mirrored), ${p.from + 2}:00 to ${p.to + 2}:00 SAST. Stop ${p.slAtr} ATR, target ${p.tpR}R`,
    signal(d, i, p) {
      if (p.to <= p.from || !inWindow(d, i, p.from, p.to)) return null;
      const f = EMA(d, p.fast)[i], s = EMA(d, p.slow)[i], a = ATR(d)[i];
      if (Number.isNaN(s) || Number.isNaN(a)) return null;
      if (f > s && d.l[i] <= f && d.c[i] > f && d.c[i] > d.o[i]) return { side: 1, stop: d.c[i] - p.slAtr * a };
      if (f < s && d.h[i] >= f && d.c[i] < f && d.c[i] < d.o[i]) return { side: -1, stop: d.c[i] + p.slAtr * a };
      return null;
    },
  },

  bbFade: {
    id: 'bbFade', name: 'Bollinger stretch fade', family: 'mean-reversion',
    source: 'Mean reversion: fade a 5m close stretched far outside its band, in quieter hours',
    space: { len: [20, 60, 10], k: [2, 3.5, 0.25], rsiLen: [3, 14, 1], rsiEdge: [10, 30, 5], slAtr: [1, 6, 0.5], from: [0, 12, 1], to: [6, 21, 1] },
    defaults: { len: 30, k: 2.5, rsiLen: 7, rsiEdge: 20, slAtr: 2, from: 0, to: 7 },
    describe: (p) => `Buy when the close is ${p.k} sd under its ${p.len}-bar mean and RSI(${p.rsiLen}) < ${p.rsiEdge} (sells mirrored), ${p.from + 2}:00 to ${p.to + 2}:00 SAST. Stop ${p.slAtr} ATR, target ${p.tpR}R`,
    signal(d, i, p) {
      if (p.to <= p.from || !inWindow(d, i, p.from, p.to)) return null;
      const z = Z(d, p.len)[i], r = RSI(d, p.rsiLen)[i], a = ATR(d)[i];
      if (Number.isNaN(z) || Number.isNaN(r) || Number.isNaN(a)) return null;
      if (z < -p.k && r < p.rsiEdge) return { side: 1, stop: d.c[i] - p.slAtr * a };
      if (z > p.k && r > 100 - p.rsiEdge) return { side: -1, stop: d.c[i] + p.slAtr * a };
      return null;
    },
  },

  momentum: {
    id: 'momentum', name: 'Momentum burst follow-through', family: 'momentum',
    source: 'Impulse candles: a big bar that closes near its extreme, with the trend, tends to follow through',
    space: { k: [1.5, 4, 0.5], closePct: [0.1, 0.35, 0.05], trend: [50, 200, 50], stopMode: [0, 1, 1], slAtr: [0.5, 5, 0.5], from: [6, 13, 1], to: [10, 19, 1] },
    defaults: { k: 2.5, closePct: 0.2, trend: 100, stopMode: 0, slAtr: 1.5, from: 7, to: 17 },
    describe: (p) => `Buy a 5m bar ${p.k}x the average range that closes in its top ${Math.round(p.closePct * 100)}%, above EMA${p.trend} (sells mirrored), ${p.from + 2}:00 to ${p.to + 2}:00 SAST. Stop ${p.stopMode ? `${p.slAtr} ATR` : "at the bar's far end"}, target ${p.tpR}R`,
    signal(d, i, p) {
      if (p.to <= p.from || !inWindow(d, i, p.from, p.to)) return null;
      const a = ATR(d)[i - 1], e = EMA(d, p.trend)[i];
      if (Number.isNaN(a) || Number.isNaN(e)) return null;
      const rng = d.h[i] - d.l[i];
      if (rng < p.k * a) return null;
      if ((d.h[i] - d.c[i]) / rng <= p.closePct && d.c[i] > e) return { side: 1, stop: p.stopMode ? d.c[i] - p.slAtr * a : d.l[i] };
      if ((d.c[i] - d.l[i]) / rng <= p.closePct && d.c[i] < e) return { side: -1, stop: p.stopMode ? d.c[i] + p.slAtr * a : d.h[i] };
      return null;
    },
  },

  pdBreak: {
    id: 'pdBreak', name: "Yesterday's high/low breakout", family: 'breakout',
    source: "Key levels: a clean 5m close through yesterday's high or low during London/New York often runs",
    space: { bufAtr: [0, 1, 0.25], slAtr: [1, 6, 0.5], from: [6, 13, 1], to: [10, 19, 1] },
    defaults: { bufAtr: 0.25, slAtr: 2, from: 7, to: 16 },
    describe: (p) => `Buy a close above yesterday's high (+${p.bufAtr} ATR), sell a close below yesterday's low, ${p.from + 2}:00 to ${p.to + 2}:00 SAST. Stop ${p.slAtr} ATR, target ${p.tpR}R`,
    signal(d, i, p) {
      if (p.to <= p.from || !inWindow(d, i, p.from, p.to)) return null;
      const pd = PREV_DAY(d), a = ATR(d)[i], hi = pd.hi[i], lo = pd.lo[i];
      if (Number.isNaN(hi) || Number.isNaN(a)) return null;
      if (d.c[i] > hi + p.bufAtr * a && d.c[i - 1] <= hi + p.bufAtr * a) return { side: 1, stop: d.c[i] - p.slAtr * a };
      if (d.c[i] < lo - p.bufAtr * a && d.c[i - 1] >= lo - p.bufAtr * a) return { side: -1, stop: d.c[i] + p.slAtr * a };
      return null;
    },
  },

  pdSweep: {
    id: 'pdSweep', name: "Yesterday's high/low sweep and reclaim", family: 'liquidity',
    source: "Reel idea from the earlier R&D notes (Raza): price runs yesterday's high/low where stops sit, then closes back inside. Now on 5m",
    space: { minSweepAtr: [0, 1.5, 0.25], bufAtr: [0, 1, 0.25], from: [6, 13, 1], to: [10, 19, 1] },
    defaults: { minSweepAtr: 0.25, bufAtr: 0.25, from: 7, to: 16 },
    describe: (p) => `Buy when a 5m bar wicks ${p.minSweepAtr}+ ATR under yesterday's low and closes back above it (sells mirrored at the high), ${p.from + 2}:00 to ${p.to + 2}:00 SAST. Stop past the wick, target ${p.tpR}R`,
    signal(d, i, p) {
      if (p.to <= p.from || !inWindow(d, i, p.from, p.to)) return null;
      const pd = PREV_DAY(d), a = ATR(d)[i], hi = pd.hi[i], lo = pd.lo[i];
      if (Number.isNaN(hi) || Number.isNaN(a)) return null;
      if (d.l[i] < lo - p.minSweepAtr * a && d.c[i] > lo) return { side: 1, stop: d.l[i] - p.bufAtr * a };
      if (d.h[i] > hi + p.minSweepAtr * a && d.c[i] < hi) return { side: -1, stop: d.h[i] + p.bufAtr * a };
      return null;
    },
  },
};

export const STRAT_LIST = Object.values(STRATS5);
/** Full search space and defaults for a card (its own params plus the shared trade management). */
export const spaceOf = (id) => ({ ...STRATS5[id].space, ...FILTER_SPACE, ...COMMON_SPACE });
export const defaultsOf = (id) => ({ ...STRATS5[id].defaults, ...COMMON_DEFAULTS });
