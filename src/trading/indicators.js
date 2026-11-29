// Indicators return arrays aligned with bars; NaN until enough history exists.

export function sma(values, n) {
  const out = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** Wilder RSI. */
export function rsi(values, n) {
  const out = new Array(values.length).fill(NaN);
  let gain = 0, loss = 0;
  for (let i = 1; i < values.length; i++) {
    const ch = values[i] - values[i - 1];
    const g = Math.max(ch, 0), l = Math.max(-ch, 0);
    if (i <= n) {
      gain += g; loss += l;
      if (i === n) { gain /= n; loss /= n; out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss); }
    } else {
      gain = (gain * (n - 1) + g) / n;
      loss = (loss * (n - 1) + l) / n;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
  }
  return out;
}

/** Average true range (simple mean of true range). */
export function atr(bars, n) {
  const tr = bars.map((b, i) => (i === 0 ? b.high - b.low
    : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close))));
  return sma(tr, n);
}

export function highest(values, n) {
  return values.map((_, i) => (i < n - 1 ? NaN : Math.max(...values.slice(i - n + 1, i + 1))));
}

export function lowest(values, n) {
  return values.map((_, i) => (i < n - 1 ? NaN : Math.min(...values.slice(i - n + 1, i + 1))));
}

/** Volume relative to its n-day average. */
export function relVolume(bars, n) {
  const avg = sma(bars.map((b) => b.volume), n);
  return bars.map((b, i) => b.volume / avg[i]);
}
