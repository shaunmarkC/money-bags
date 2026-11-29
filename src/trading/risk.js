// Risk slider maths. For each risk level we resample real daily returns of the desk's live
// leaderboard (out-of-sample + hold-out, never the in-sample data evolution was fitted on) into
// thousands of possible 12-month paths, scale them by the level's leverage, and report the spread.
// These are projections from history, not promises: the UI says so next to every number.

import { rngFrom } from './evolution.js';

const pct = (arr, q) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(q * arr.length)))];

/**
 * @param rets   daily portfolio returns at leverage 1
 * @param opts   { leverage, startingEquity, days, runs, block, killPct, dailyLossPct, seed }
 */
export function project(rets, opts = {}) {
  return projectStreams([{ rets, weight: opts.leverage ?? 1 }], opts);
}

/**
 * Streams are resampled independently (the two desks' data cover different years, so their
 * day-by-day correlation can't be measured; this assumes they are unrelated, which flatters a mix a little).
 */
export function projectStreams(streams, { leverage = 1, startingEquity = 10000, days = 252, runs = 2000, block = 10, killPct = 10, dailyLossPct = 2, seed = 7 } = {}) {
  streams = streams.filter((s) => s.rets.length);
  if (!streams.length) return null;
  const rng = rngFrom(seed);
  const finals = [], dds = [];
  let killed = 0, lost = 0, breachDays = 0;
  for (let r = 0; r < runs; r++) {
    let eq = 1, peak = 1, mdd = 0, dead = false;
    for (let d = 0; d < days; ) {
      const starts = streams.map((s) => Math.floor(rng() * s.rets.length));
      for (let k = 0; k < block && d < days; k++, d++) {
        if (dead) continue;
        let x = 0;
        streams.forEach((s, j) => { x += s.rets[(starts[j] + k) % s.rets.length] * s.weight; });
        x = Math.max(-1, x);
        if (x < -dailyLossPct / 100) breachDays++;
        eq *= 1 + x;
        peak = Math.max(peak, eq);
        mdd = Math.max(mdd, 1 - eq / peak);
        if (mdd > killPct / 100) dead = true; // the kill switch stops the desk: losses freeze here
      }
    }
    if (dead) killed++;
    if (eq < 1) lost++;
    finals.push(eq);
    dds.push(mdd);
  }
  finals.sort((a, b) => a - b);
  dds.sort((a, b) => a - b);
  const usd = (x) => Math.round((x - 1) * startingEquity); // in the account currency (rand)
  return {
    leverage,
    bad: usd(pct(finals, 0.05)),        // 1-in-20 bad year
    typical: usd(pct(finals, 0.5)),     // median year
    good: usd(pct(finals, 0.95)),       // 1-in-20 good year
    typicalPct: +((pct(finals, 0.5) - 1) * 100).toFixed(1),
    typicalMaxDrawdownPct: +(pct(dds, 0.5) * 100).toFixed(1),
    worstMaxDrawdownPct: +(pct(dds, 0.95) * 100).toFixed(1),
    chanceOfLosingYearPct: +((lost / runs) * 100).toFixed(1),
    chanceKillSwitchPct: +((killed / runs) * 100).toFixed(1),
    dailyLossBreachesPerYear: +(breachDays / runs).toFixed(1),
  };
}

import { sizePositions, deskEquity, accountOf } from './sizing.js';

/**
 * Projections for every risk level, for a real-sized desk (rand).
 * `base` = sum of the desk's live strategies' daily returns (each at weight 1). At each level the
 * position is sized from the desk's rand equity and rounded to the broker's minimum and step,
 * so a level the broker can't fill shows as untradable instead of a fantasy number.
 */
export function projectLevels(config, desk, base, nStrategies, equity = deskEquity(config, desk.id)) {
  const p = config.trading.paper;
  return config.trading.risk.levels.map((lv) => {
    const sz = sizePositions(config, desk, nStrategies, lv.leverage, equity);
    const proj = projectStreams([{ rets: base, weight: sz.weight }], { leverage: lv.leverage, startingEquity: equity, killPct: p.maxDrawdownKillPct, dailyLossPct: p.dailyLossLimitPct });
    return { ...lv, ...proj, positionZar: sz.position, targetZar: sz.target, tradable: sz.tradable, effectiveLeverage: +(sz.weight * nStrategies).toFixed(2), equity };
  });
}

/** Combined view: the whole account, each desk on its own share and risk level. */
export function projectCombined(config, deskSeries, levels) {
  const ids = Object.keys(deskSeries).filter((id) => deskSeries[id].rets.length && !config.trading.desks.find((d) => d.id === id)?.parked);
  if (!ids.length) return null;
  const p = config.trading.paper;
  const acc = accountOf(config);
  const total = acc.startingEquity;
  const streams = ids.map((id) => {
    const desk = config.trading.desks.find((d) => d.id === id);
    const eq = deskEquity(config, id);
    if (desk.kind === 'scalp') { const lv = desk.riskLevels.find((l) => l.level === levels[id]) || desk.riskLevels[0]; return { rets: deskSeries[id].rets, weight: (lv.riskPct / 100) * (eq / total) }; }
    const lev = config.trading.risk.levels.find((l) => l.level === levels[id])?.leverage ?? 1;
    const sz = sizePositions(config, desk, deskSeries[id].n || 1, lev, eq);
    return { rets: deskSeries[id].rets, weight: sz.weight * (eq / total) };
  });
  const sc = config.trading.desks.find((d) => d.kind === 'scalp');
  return projectStreams(streams, { startingEquity: total, killPct: sc?.limits?.maxDrawdownKillPct ?? p.maxDrawdownKillPct, dailyLossPct: sc?.limits?.dailyLossLimitPct ?? p.dailyLossLimitPct, block: 5 });
}
