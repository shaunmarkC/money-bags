// Strategy rule cards. Each card is pure data + functions so the Mutator can vary it.
// Signals are decided at the CLOSE of bar i and filled at the OPEN of bar i+1 (no look-ahead).

import { sma, rsi, atr, highest, lowest, relVolume } from './indicators.js';

const memo = new WeakMap();
/** Cache indicator arrays per bars-array so mutations don't recompute everything. */
function cached(bars, key, fn) {
  let m = memo.get(bars);
  if (!m) { m = new Map(); memo.set(bars, m); }
  if (!m.has(key)) m.set(key, fn());
  return m.get(key);
}
const closes = (bars) => cached(bars, 'close', () => bars.map((b) => b.close));
const SMA = (bars, n) => cached(bars, `sma${n}`, () => sma(closes(bars), n));
const RSI = (bars, n) => cached(bars, `rsi${n}`, () => rsi(closes(bars), n));
const ATR = (bars, n) => cached(bars, `atr${n}`, () => atr(bars, n));
const HI = (bars, n) => cached(bars, `hi${n}`, () => highest(bars.map((b) => b.high), n));
const LO = (bars, n) => cached(bars, `lo${n}`, () => lowest(bars.map((b) => b.low), n));
const RVOL = (bars) => cached(bars, 'rvol', () => relVolume(bars, 20));
/** Z-score of the close against its n-day mean and standard deviation (Bollinger distance). */
const Z = (bars, n) => cached(bars, `z${n}`, () => {
  const c = closes(bars);
  return c.map((x, i) => {
    if (i < n - 1) return NaN;
    let s = 0, q = 0;
    for (let k = i - n + 1; k <= i; k++) { s += c[k]; q += c[k] * c[k]; }
    const m = s / n, sd = Math.sqrt(Math.max(0, q / n - m * m));
    return sd > 0 ? (x - m) / sd : 0;
  });
});

/**
 * Optional filters the Mutator can switch on. Each returns true when a trade on `side` is allowed at bar i.
 * These are the "add an indicator for confirmation" variations Shaun asked for.
 */
export const FILTERS = {
  trend200: { label: 'Trend filter (200-day MA)', allow: (bars, i, side) => {
    const m = SMA(bars, 200)[i]; return !Number.isNaN(m) && (side > 0 ? bars[i].close > m : bars[i].close < m);
  } },
  trend50: { label: 'Trend filter (50-day MA)', allow: (bars, i, side) => {
    const m = SMA(bars, 50)[i]; return !Number.isNaN(m) && (side > 0 ? bars[i].close > m : bars[i].close < m);
  } },
  volumeSpike: { label: 'Volume confirmation (1.2x avg)', allow: (bars, i) => RVOL(bars)[i] > 1.2 },
  calmVol: { label: 'Skip high-volatility regimes', allow: (bars, i) => {
    const a = ATR(bars, 14)[i]; return !Number.isNaN(a) && a / bars[i].close < 0.025;
  } },
};

const longShort = (allowShort, side) => side > 0 || allowShort;

export const STRATEGIES = {
  rsi2: {
    id: 'rsi2',
    name: 'RSI(2) mean reversion',
    source: 'Web: Larry Connors, Short Term Trading Strategies That Work',
    family: 'mean-reversion',
    space: { rsiLen: [2, 4, 1], entry: [3, 20, 1], exitRsi: [55, 85, 5], exitSma: [3, 10, 1], maxHold: [3, 15, 1], stopAtr: [0, 4, 0.5] },
    defaults: { rsiLen: 2, entry: 10, exitRsi: 70, exitSma: 5, maxHold: 10, stopAtr: 0, allowShort: false, filters: ['trend200'] },
    describe: (p) => `Buy when RSI(${p.rsiLen}) < ${p.entry}; exit when close > ${p.exitSma}-day MA or RSI > ${p.exitRsi}${p.allowShort ? '; mirrored shorts' : ''}`,
    entry(bars, i, p) {
      const r = RSI(bars, p.rsiLen)[i];
      if (Number.isNaN(r)) return null;
      const a = ATR(bars, 14)[i];
      if (r < p.entry) return { side: 1, stop: p.stopAtr ? bars[i].close - p.stopAtr * a : null };
      if (p.allowShort && r > 100 - p.entry) return { side: -1, stop: p.stopAtr ? bars[i].close + p.stopAtr * a : null };
      return null;
    },
    exit(bars, i, pos, p) {
      const r = RSI(bars, p.rsiLen)[i];
      const m = SMA(bars, p.exitSma)[i];
      return pos.side > 0 ? (bars[i].close > m || r > p.exitRsi) : (bars[i].close < m || r < 100 - p.exitRsi);
    },
  },

  ibs: {
    id: 'ibs',
    name: 'Internal bar strength reversal',
    source: 'Web: IBS studies on index ETFs (quantified-strategies style)',
    family: 'mean-reversion',
    space: { ibsEntry: [0.05, 0.3, 0.05], maxHold: [2, 10, 1], stopAtr: [0, 4, 0.5] },
    defaults: { ibsEntry: 0.2, maxHold: 5, stopAtr: 0, allowShort: false, filters: ['trend200'] },
    describe: (p) => `Buy when the day closes in the bottom ${Math.round(p.ibsEntry * 100)}% of its range; exit when close > previous high`,
    entry(bars, i, p) {
      const b = bars[i];
      const range = b.high - b.low;
      if (range <= 0) return null;
      const ibs = (b.close - b.low) / range;
      const a = ATR(bars, 14)[i];
      if (ibs < p.ibsEntry) return { side: 1, stop: p.stopAtr ? b.close - p.stopAtr * a : null };
      if (p.allowShort && ibs > 1 - p.ibsEntry) return { side: -1, stop: p.stopAtr ? b.close + p.stopAtr * a : null };
      return null;
    },
    exit(bars, i, pos) {
      return pos.side > 0 ? bars[i].close > bars[i - 1].high : bars[i].close < bars[i - 1].low;
    },
  },

  boxTheory: {
    id: 'boxTheory',
    name: 'Box theory (previous day box + wick rejection)',
    source: 'Reel: The Rumers "The box theory"; rules from the Box Theory Strategy PDF',
    family: 'levels',
    space: { zone: [0.2, 0.45, 0.05], wickRatio: [0.3, 0.7, 0.1], targetR: [1, 3, 0.5], maxHold: [2, 10, 1] },
    defaults: { zone: 0.35, wickRatio: 0.5, targetR: 2, maxHold: 5, allowShort: true, filters: [] },
    describe: (p) => `Box = yesterday's high/low. Longs only in the bottom ${Math.round(p.zone * 100)}% of the box on a rejection wick >= ${Math.round(p.wickRatio * 100)}% of the bar, shorts mirrored; target ${p.targetR}R`,
    entry(bars, i, p) {
      if (i < 1) return null;
      const prev = bars[i - 1], b = bars[i];
      const boxH = prev.high, boxL = prev.low, box = boxH - boxL;
      const range = b.high - b.low;
      if (box <= 0 || range <= 0) return null;
      const pos = (b.close - boxL) / box;
      const lowerWick = (Math.min(b.open, b.close) - b.low) / range;
      const upperWick = (b.high - Math.max(b.open, b.close)) / range;
      if (pos < p.zone && lowerWick >= p.wickRatio && b.close > b.open) {
        const stop = b.low; const risk = b.close - stop;
        return risk > 0 ? { side: 1, stop, target: b.close + p.targetR * risk } : null;
      }
      if (longShort(p.allowShort, -1) && pos > 1 - p.zone && upperWick >= p.wickRatio && b.close < b.open) {
        const stop = b.high; const risk = stop - b.close;
        return risk > 0 ? { side: -1, stop, target: b.close - p.targetR * risk } : null;
      }
      return null;
    },
    exit: () => false,
  },

  sweepReclaim: {
    id: 'sweepReclaim',
    name: 'Previous-day high/low sweep and reclaim',
    source: "Reel: Raza (@razatrades69): price runs yesterday's high/low where stops sit, then closes back inside",
    family: 'levels',
    space: { stopAtr: [0, 1.5, 0.25], targetMode: [0, 2, 1], targetR: [1, 3, 0.5], maxHold: [1, 8, 1] },
    defaults: { stopAtr: 0.25, targetMode: 0, targetR: 2, maxHold: 3, allowShort: true, filters: [] },
    describe: (p) => `Long when price trades below yesterday's low and closes back above it (shorts mirrored at the high). Target: ${['opposite side of yesterday', p.targetR + 'R', "yesterday's midpoint"][p.targetMode]}`,
    entry(bars, i, p) {
      if (i < 1) return null;
      const prev = bars[i - 1], b = bars[i];
      const a = ATR(bars, 14)[i];
      if (Number.isNaN(a)) return null;
      const mid = (prev.high + prev.low) / 2;
      if (b.low < prev.low && b.close > prev.low) {
        const stop = b.low - p.stopAtr * a; const risk = b.close - stop;
        const target = [prev.high, b.close + p.targetR * risk, mid][p.targetMode];
        return risk > 0 && target > b.close ? { side: 1, stop, target } : null;
      }
      if (p.allowShort && b.high > prev.high && b.close < prev.high) {
        const stop = b.high + p.stopAtr * a; const risk = stop - b.close;
        const target = [prev.low, b.close - p.targetR * risk, mid][p.targetMode];
        return risk > 0 && target < b.close ? { side: -1, stop, target } : null;
      }
      return null;
    },
    exit: () => false,
  },

  double7: {
    id: 'double7',
    name: 'Double 7s pullback',
    source: 'Web: Larry Connors & Cesar Alvarez, double 7s',
    family: 'mean-reversion',
    space: { lookback: [5, 10, 1], exitLookback: [5, 10, 1], maxHold: [5, 20, 1], stopAtr: [0, 4, 0.5] },
    defaults: { lookback: 7, exitLookback: 7, maxHold: 15, stopAtr: 0, allowShort: false, filters: ['trend200'] },
    describe: (p) => `Buy a close at a ${p.lookback}-day low; sell a close at a ${p.exitLookback}-day high`,
    entry(bars, i, p) {
      const lo = LO(bars, p.lookback)[i], hi = HI(bars, p.lookback)[i], a = ATR(bars, 14)[i];
      if (Number.isNaN(lo) || Number.isNaN(a)) return null;
      if (bars[i].close <= Math.min(...bars.slice(i - p.lookback + 1, i + 1).map((b) => b.close))) return { side: 1, stop: p.stopAtr ? bars[i].close - p.stopAtr * a : null };
      if (p.allowShort && bars[i].close >= Math.max(...bars.slice(i - p.lookback + 1, i + 1).map((b) => b.close))) return { side: -1, stop: p.stopAtr ? bars[i].close + p.stopAtr * a : null };
      return null;
    },
    exit(bars, i, pos, p) {
      const w = bars.slice(i - p.exitLookback + 1, i + 1).map((b) => b.close);
      return pos.side > 0 ? bars[i].close >= Math.max(...w) : bars[i].close <= Math.min(...w);
    },
  },

  bandFade: {
    id: 'bandFade',
    name: 'Bollinger band fade',
    source: 'Web: classic range-trading on FX majors and metals; added for the Forex & Commodities desk',
    family: 'mean-reversion',
    space: { len: [10, 30, 5], k: [1.5, 3, 0.25], exitZ: [-0.5, 0.5, 0.25], maxHold: [3, 15, 1], stopAtr: [0, 3, 0.5] },
    defaults: { len: 20, k: 2, exitZ: 0, maxHold: 8, stopAtr: 0, allowShort: true, filters: [] },
    describe: (p) => `Buy a close ${p.k} standard deviations under the ${p.len}-day mean; exit back at ${p.exitZ} sd${p.allowShort ? '; mirrored shorts' : ''}`,
    entry(bars, i, p) {
      const z = Z(bars, p.len)[i], a = ATR(bars, 14)[i];
      if (Number.isNaN(z) || Number.isNaN(a)) return null;
      if (z < -p.k) return { side: 1, stop: p.stopAtr ? bars[i].close - p.stopAtr * a : null };
      if (p.allowShort && z > p.k) return { side: -1, stop: p.stopAtr ? bars[i].close + p.stopAtr * a : null };
      return null;
    },
    exit(bars, i, pos, p) {
      const z = Z(bars, p.len)[i];
      return pos.side > 0 ? z > p.exitZ : z < -p.exitZ;
    },
  },

  donchian: {
    id: 'donchian',
    name: 'Donchian breakout (low hit rate, big winners)',
    source: 'Web: Turtle-style breakout, added as a diversifier to the mean-reversion set',
    family: 'trend',
    space: { entryLen: [20, 100, 10], exitLen: [10, 50, 5], stopAtr: [1, 5, 0.5] },
    defaults: { entryLen: 55, exitLen: 20, stopAtr: 3, maxHold: 120, allowShort: false, filters: [] },
    describe: (p) => `Buy a close above the ${p.entryLen}-day high; exit on a ${p.exitLen}-day low or a ${p.stopAtr} ATR stop`,
    entry(bars, i, p) {
      if (i < 1) return null;
      const h = HI(bars, p.entryLen)[i - 1], l = LO(bars, p.entryLen)[i - 1], a = ATR(bars, 20)[i];
      if (Number.isNaN(h) || Number.isNaN(a)) return null;
      if (bars[i].close > h) return { side: 1, stop: bars[i].close - p.stopAtr * a };
      if (p.allowShort && bars[i].close < l) return { side: -1, stop: bars[i].close + p.stopAtr * a };
      return null;
    },
    exit(bars, i, pos, p) {
      const l = LO(bars, p.exitLen)[i - 1], h = HI(bars, p.exitLen)[i - 1];
      return pos.side > 0 ? bars[i].close < l : bars[i].close > h;
    },
  },

  orb5: {
    id: 'orb5', name: '5-minute opening range breakout', family: 'intraday', needsIntraday: true,
    source: 'Web: Zarattini & Aziz (2023); parked until an intraday feed is connected',
    describe: () => 'Trade the break of the first 5-minute candle, stop at the other side, exit at the close',
  },
  valueArea80: {
    id: 'valueArea80', name: 'Value area 80% rule', family: 'intraday', needsIntraday: true,
    source: 'Reel: Funded Prop Trader (value area trade); parked until an intraday feed is connected',
    describe: () => "Open outside yesterday's value area, re-enter and hold two 30-min bars, target the far side",
  },
};

export const ACTIVE_STRATEGIES = Object.values(STRATEGIES).filter((s) => !s.needsIntraday);
export const PARKED_STRATEGIES = Object.values(STRATEGIES).filter((s) => s.needsIntraday);
