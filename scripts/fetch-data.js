// Re-download the daily price files from the public GitHub datasets listed in data/prices/SOURCES.md.
// Later sources win on overlapping dates. Usage: node scripts/fetch-data.js
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/prices');
const GH = (repo, file) => [`https://raw.githubusercontent.com/${repo}/master/${file}`, `https://raw.githubusercontent.com/${repo}/main/${file}`];
const FE = (sym) => GH('azataiot/FE-Data', `data/ohlcv/${sym}.csv`);

const SOURCES = {
  SPY: [GH('quantstart/qstrader', 'data/SPY.csv'), GH('chrisconlan/algorithmic-trading-with-python', 'data/SPY.csv'), GH('fja05680/brownbear', 'symbol-cache/SPY.csv')],
  QQQ: [GH('11bblandin/quantfiction', 'data/QQQ.csv'), GH('jiewwantan/StarTrader', 'data/QQQ.csv'), GH('fja05680/brownbear', 'symbol-cache/QQQ.csv')],
  EURUSD: [FE('EURUSD=X')], GBPUSD: [FE('GBPUSD=X')], USDJPY: [FE('JPY=X')], AUDUSD: [FE('AUDUSD=X')],
  XAUUSD: [FE('GC=F')], XAGUSD: [FE('SI=F')], BRENT: [FE('BZ=F')], COPPER: [FE('HG=F')],
};

async function get(urls) {
  for (const u of urls) { const r = await fetch(u); if (r.ok) return r.text(); }
  throw new Error(`Could not fetch ${urls[0]}`);
}

function parse(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/);
  const cols = head.toLowerCase().split(',').map((c) => c.trim());
  const ix = (n) => cols.indexOf(n);
  const [d, o, h, l, c, v] = ['date', 'open', 'high', 'low', 'close', 'volume'].map(ix);
  const out = new Map();
  for (const row of rows) {
    const x = row.split(',');
    const bar = { date: x[d].slice(0, 10), open: +x[o], high: +x[h], low: +x[l], close: +x[c], volume: v >= 0 ? Math.round(+x[v] || 0) : 0 };
    if (![bar.open, bar.high, bar.low, bar.close].every((n) => Number.isFinite(n) && n > 0)) continue;
    bar.high = Math.max(bar.high, bar.open, bar.close);
    bar.low = Math.min(bar.low, bar.open, bar.close);
    out.set(bar.date, bar);
  }
  return out;
}

for (const [sym, sources] of Object.entries(SOURCES)) {
  const merged = new Map();
  for (const urls of sources) for (const [k, b] of parse(await get(urls))) merged.set(k, b);
  const bars = [...merged.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const g = (n) => +n.toPrecision(6);
  writeFileSync(path.join(OUT, `${sym}.csv`), ['date,open,high,low,close,volume', ...bars.map((b) => [b.date, g(b.open), g(b.high), g(b.low), g(b.close), b.volume].join(','))].join('\n') + '\n');
  console.log(`${sym}: ${bars.length} bars, ${bars[0].date} to ${bars.at(-1).date}`);
}
