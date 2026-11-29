// 5-minute bars for the Forex & Gold desk. One-off download: 5 years of Dukascopy M1 bid/ask,
// resampled to 5m bid OHLC plus the real median spread per bar (see data/intraday/SOURCES.md).
// Bars are kept in typed arrays: ~370k bars per symbol, so this stays fast.

import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/intraday');
const cache = new Map();

/** Instrument facts for sizing and costs. Lot = 100,000 units FX, 100 oz gold; step 0.01 lot. */
export const INSTRUMENTS = {
  EURUSD: { name: 'EUR/USD', quote: 'USD', lot: 100000, pip: 0.0001, dp: 5 },
  GBPUSD: { name: 'GBP/USD', quote: 'USD', lot: 100000, pip: 0.0001, dp: 5 },
  AUDUSD: { name: 'AUD/USD', quote: 'USD', lot: 100000, pip: 0.0001, dp: 5 },
  USDJPY: { name: 'USD/JPY', quote: 'JPY', lot: 100000, pip: 0.01, dp: 3 },
  XAUUSD: { name: 'Gold', quote: 'USD', lot: 100, pip: 0.1, dp: 2 },
};

export const hasData = (symbol) => existsSync(path.join(DIR, `${symbol}_5m.csv.gz`));

/**
 * @returns {{symbol, n, t: Float64Array (unix sec), o,h,l,c,sp: Float64Array, day: Int32Array (UTC day number), min: Int16Array (UTC minute of day), dow: Int8Array}}
 */
export function load5m(symbol) {
  if (cache.has(symbol)) return cache.get(symbol);
  const text = gunzipSync(readFileSync(path.join(DIR, `${symbol}_5m.csv.gz`))).toString('utf8');
  const lines = text.split('\n');
  const n = lines.length - (lines.at(-1) === '' ? 2 : 1);
  const d = { symbol, n, t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n), sp: new Float64Array(n), day: new Int32Array(n), min: new Int16Array(n), dow: new Int8Array(n) };
  for (let i = 0; i < n; i++) {
    const a = lines[i + 1].split(',');
    const t = +a[0];
    d.t[i] = t; d.o[i] = +a[1]; d.h[i] = +a[2]; d.l[i] = +a[3]; d.c[i] = +a[4]; d.sp[i] = +a[5];
    d.day[i] = Math.floor(t / 86400); d.min[i] = Math.floor((t % 86400) / 60); d.dow[i] = (d.day[i] + 4) % 7; // 0 = Sunday
  }
  d.memo = new Map();
  cache.set(symbol, d);
  return d;
}

/** First bar index at or after a date string (YYYY-MM-DD, UTC). */
export function indexAt(d, date) {
  const ts = Date.parse(`${date}T00:00:00Z`) / 1000;
  let lo = 0, hi = d.n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d.t[m] < ts) lo = m + 1; else hi = m; }
  return lo;
}

export const dateOf = (d, i) => new Date(d.t[Math.min(i, d.n - 1)] * 1000).toISOString().slice(0, 10);
export const timeOf = (d, i) => new Date(d.t[Math.min(i, d.n - 1)] * 1000).toISOString().slice(0, 16).replace('T', ' ');

// ---- indicators on 5m closes (cached per data set) ----
function memo(d, key, fn) { if (!d.memo.has(key)) d.memo.set(key, fn()); return d.memo.get(key); }

export const EMA = (d, n) => memo(d, `ema${n}`, () => {
  const out = new Float64Array(d.n); const k = 2 / (n + 1); let e = d.c[0];
  for (let i = 0; i < d.n; i++) { e = i ? d.c[i] * k + e * (1 - k) : d.c[0]; out[i] = i < n ? NaN : e; }
  return out;
});

export const ATR = (d, n = 14) => memo(d, `atr${n}`, () => {
  const out = new Float64Array(d.n); let a = 0;
  for (let i = 0; i < d.n; i++) {
    const tr = i ? Math.max(d.h[i] - d.l[i], Math.abs(d.h[i] - d.c[i - 1]), Math.abs(d.l[i] - d.c[i - 1])) : d.h[i] - d.l[i];
    a = i < n ? (a * i + tr) / (i + 1) : (a * (n - 1) + tr) / n;
    out[i] = i < n ? NaN : a;
  }
  return out;
});

/** Z-score of the close against its n-bar mean (Bollinger distance). */
export const Z = (d, n) => memo(d, `z${n}`, () => {
  const out = new Float64Array(d.n); let s = 0, q = 0;
  for (let i = 0; i < d.n; i++) {
    s += d.c[i]; q += d.c[i] * d.c[i];
    if (i >= n) { s -= d.c[i - n]; q -= d.c[i - n] * d.c[i - n]; }
    if (i < n - 1) { out[i] = NaN; continue; }
    const m = s / n, sd = Math.sqrt(Math.max(0, q / n - m * m));
    out[i] = sd > 0 ? (d.c[i] - m) / sd : 0;
  }
  return out;
});

export const RSI = (d, n) => memo(d, `rsi${n}`, () => {
  const out = new Float64Array(d.n); let up = 0, dn = 0;
  for (let i = 1; i < d.n; i++) {
    const ch = d.c[i] - d.c[i - 1];
    up = (up * (n - 1) + Math.max(ch, 0)) / n; dn = (dn * (n - 1) + Math.max(-ch, 0)) / n;
    out[i] = i < n ? NaN : dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
  }
  out[0] = NaN;
  return out;
});

/**
 * Session box per UTC day: high/low of bars with minute in [fromMin, toMin). Value at bar i is the box of
 * that bar's day, but only once the box window has closed (NaN before), so there is no look-ahead.
 */
export const BOX = (d, fromMin, toMin) => memo(d, `box${fromMin}-${toMin}`, () => {
  const hi = new Float64Array(d.n).fill(NaN), lo = new Float64Array(d.n).fill(NaN);
  let day = -1, bh = -Infinity, bl = Infinity;
  for (let i = 0; i < d.n; i++) {
    if (d.day[i] !== day) { day = d.day[i]; bh = -Infinity; bl = Infinity; }
    const m = d.min[i];
    if (m >= fromMin && m < toMin) { bh = Math.max(bh, d.h[i]); bl = Math.min(bl, d.l[i]); }
    else if (m >= toMin && bh > -Infinity) { hi[i] = bh; lo[i] = bl; }
  }
  return { hi, lo };
});

/** Previous UTC day's high and low, known from the first bar of the new day (no look-ahead). Weekends skipped. */
export const PREV_DAY = (d) => memo(d, 'pd', () => {
  const hi = new Float64Array(d.n).fill(NaN), lo = new Float64Array(d.n).fill(NaN);
  let day = -1, ch = -Infinity, cl = Infinity, ph = NaN, pl = NaN;
  for (let i = 0; i < d.n; i++) {
    if (d.day[i] !== day) { if (day >= 0) { ph = ch; pl = cl; } day = d.day[i]; ch = -Infinity; cl = Infinity; }
    hi[i] = ph; lo[i] = pl;
    ch = Math.max(ch, d.h[i]); cl = Math.min(cl, d.l[i]);
  }
  return { hi, lo };
});
