import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/prices');
const cache = new Map();

/** Load daily bars for a symbol: [{date, open, high, low, close, volume}], oldest first. */
export function loadBars(symbol) {
  if (cache.has(symbol)) return cache.get(symbol);
  const text = readFileSync(path.join(DIR, `${symbol}.csv`), 'utf8').trim().split('\n');
  const bars = text.slice(1).map((line) => {
    const [date, open, high, low, close, volume] = line.split(',');
    return { date, open: +open, high: +high, low: +low, close: +close, volume: +volume };
  });
  cache.set(symbol, bars);
  return bars;
}

/** Split bars into research (in-sample + walk-forward) and an untouched hold-out tail. */
export function splitHoldout(bars, holdoutMonths) {
  const last = new Date(bars.at(-1).date);
  const cut = new Date(last);
  cut.setMonth(cut.getMonth() - holdoutMonths);
  const cutStr = cut.toISOString().slice(0, 10);
  const idx = bars.findIndex((b) => b.date > cutStr);
  return { research: bars.slice(0, idx), holdout: bars.slice(Math.max(0, idx - 250)), holdoutStart: bars[idx].date };
}
