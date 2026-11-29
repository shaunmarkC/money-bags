// Performance metrics, fitness score and the deflated Sharpe ratio.

export function metrics(trades, years = null) {
  const n = trades.length;
  if (!n) return { trades: 0, winRate: 0, avgRet: 0, profitFactor: 0, maxDD: 0, totalRet: 0, sharpe: 0, tstat: 0, avgBars: 0, cagr: 0 };
  const rets = trades.map((t) => t.ret);
  const wins = rets.filter((r) => r > 0);
  const losses = rets.filter((r) => r <= 0);
  const mean = rets.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, n - 1)) || 1e-9;
  let eq = 1, peak = 1, maxDD = 0;
  for (const r of rets) { eq *= 1 + r; peak = Math.max(peak, eq); maxDD = Math.max(maxDD, 1 - eq / peak); }
  const grossW = wins.reduce((a, b) => a + b, 0), grossL = -losses.reduce((a, b) => a + b, 0);
  const span = years ?? Math.max(0.25, (new Date(trades.at(-1).exitDate) - new Date(trades[0].entryDate)) / 3.156e10);
  const perYear = n / span;
  return {
    trades: n,
    winRate: wins.length / n,
    avgRet: mean,
    avgWin: wins.length ? grossW / wins.length : 0,
    avgLoss: losses.length ? -grossL / losses.length : 0,
    profitFactor: grossL > 0 ? grossW / grossL : grossW > 0 ? 99 : 0,
    maxDD,
    totalRet: eq - 1,
    cagr: Math.pow(eq, 1 / span) - 1,
    sharpe: (mean / sd) * Math.sqrt(perYear),
    perTradeSharpe: mean / sd,
    tstat: (mean / sd) * Math.sqrt(n),
    avgBars: trades.reduce((a, t) => a + t.bars, 0) / n,
    skew: moment(rets, mean, sd, 3),
    kurt: moment(rets, mean, sd, 4),
  };
}

function moment(xs, mean, sd, k) {
  return xs.reduce((a, x) => a + ((x - mean) / sd) ** k, 0) / xs.length;
}

/**
 * Fitness = statistical strength of the edge (t-stat), nudged up by hit rate (Shaun wants high hit rates)
 * and down by drawdown. Needs a minimum trade count to count at all.
 */
export function fitness(m, minTrades = 20) {
  if (m.trades < minTrades || m.avgRet <= 0) return Math.min(0, m.tstat || 0) - (m.trades < minTrades ? 1 : 0);
  return m.tstat * (0.5 + m.winRate) * (1 - Math.min(m.maxDD, 0.6));
}

// ---- Deflated Sharpe ratio (Bailey & Lopez de Prado, 2014) ----
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function normInv(p) {
  // Acklam's approximation
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * Probability that the true per-trade Sharpe beats the best you'd expect from `nTrials` lucky tries.
 * @param m            metrics of the candidate (per-trade Sharpe, skew, kurtosis, trades)
 * @param trialSharpes per-trade Sharpe of every variant tried in the search
 */
export function deflatedSharpe(m, trialSharpes) {
  const N = Math.max(2, trialSharpes.length);
  const mu = trialSharpes.reduce((a, b) => a + b, 0) / N;
  const v = trialSharpes.reduce((a, s) => a + (s - mu) ** 2, 0) / Math.max(1, N - 1);
  const g = 0.5772156649;
  const sr0 = Math.sqrt(v) * ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E)));
  const sr = m.perTradeSharpe;
  const denom = Math.sqrt(Math.max(1e-9, 1 - m.skew * sr + ((m.kurt - 1) / 4) * sr * sr));
  return normCdf(((sr - sr0) * Math.sqrt(Math.max(1, m.trades - 1))) / denom);
}

/** Bootstrap the trade sequence: 5th percentile total return and 95th percentile drawdown. */
export function monteCarlo(trades, runs = 500, rng = Math.random) {
  if (trades.length < 5) return { p5Return: -1, p95DD: 1 };
  const rets = trades.map((t) => t.ret);
  const totals = [], dds = [];
  for (let k = 0; k < runs; k++) {
    let eq = 1, peak = 1, dd = 0;
    for (let j = 0; j < rets.length; j++) {
      eq *= 1 + rets[Math.floor(rng() * rets.length)];
      peak = Math.max(peak, eq); dd = Math.max(dd, 1 - eq / peak);
    }
    totals.push(eq - 1); dds.push(dd);
  }
  totals.sort((a, b) => a - b); dds.sort((a, b) => a - b);
  return { p5Return: totals[Math.floor(runs * 0.05)], p95DD: dds[Math.floor(runs * 0.95)] };
}

/** Daily position-return series (for correlation between strategies). */
export function dailySeries(trades, dates) {
  const idx = new Map(dates.map((d, i) => [d, i]));
  const s = new Array(dates.length).fill(0);
  for (const t of trades) {
    const a = idx.get(t.entryDate), b = idx.get(t.exitDate);
    if (a == null || b == null) continue;
    const per = t.ret / Math.max(1, b - a + 1);
    for (let i = a; i <= b; i++) s[i] += per;
  }
  return s;
}

export function correlation(x, y) {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}
