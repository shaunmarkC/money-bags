// Wall Street runs two desks so their volatility never mixes:
//   Equities & Indices (SPY, QQQ) and Forex & Commodities (majors, gold, silver, Brent, copper).
// Each desk has its own markets, costs, research loop, leaderboard, paper account and risk level.

import { runLab } from './evolution.js';
import { runPaper, portfolioDaily } from './paper.js';
import { projectLevels } from './risk.js';
import { sizingTable, deskEquity } from './sizing.js';
import { runScalpDesk, buildScalpResult, replay, tradesOf } from './scalp/desk5m.js';
import { SPLITS } from './scalp/lab5m.js';

/** A config whose `trading` block is narrowed to one desk, so the lab code stays desk-agnostic. */
export function deskConfig(config, desk) {
  return {
    ...config,
    trading: { ...config.trading, markets: desk.markets, costs: desk.costs, blockedFilters: desk.blockedFilters, deskName: desk.name, liveRoute: desk.liveRoute },
  };
}

export const leverageFor = (config, level) => config.trading.risk.levels.find((l) => l.level === level)?.leverage ?? 1;
export const levelsFor = (config, desk) => desk.riskLevels || config.trading.risk.levels;

/** Run one desk end to end. Returns the lab result plus paper account, risk projections and series. */
export function runDesk(config, desk, { level = config.trading.risk.defaultLevel, onLog } = {}) {
  const cfg = deskConfig(config, desk);
  const lab = runLab(cfg, { onLog });
  const live = lab.leaderboard.filter((c) => c.promotable);
  // projections use only data evolution never fitted on: out-of-sample windows plus the hold-out
  const oosStart = Object.values(lab.meta.datasets).map((d) => d.isEnd).sort()[0];
  const series = portfolioDaily(cfg, live, oosStart, desk.costs, 1); // weight 1 per strategy; sizing applied per level
  return {
    desk: { id: desk.id, name: desk.name, short: desk.short, color: desk.color, markets: desk.markets, costs: desk.costs, instrument: desk.instrument, minPositionZar: desk.minPositionZar, sizeStepZar: desk.sizeStepZar },
    ...lab,
    equityZar: deskEquity(config, desk.id),
    series: { dates: series.dates, rets: series.rets, n: live.length },
    paper: runPaper(cfg, desk, lab.leaderboard, lab.meta.holdoutStart, leverageFor(config, level)),
    projections: projectLevels(cfg, desk, series.rets, live.length),
    sizing: sizingTable(cfg, desk, live.length),
  };
}

export function runDesks(config, { levels = {}, onLog, memory, only } = {}) {
  const out = {};
  for (const desk of config.trading.desks) {
    if (only && !only.includes(desk.id)) continue;
    out[desk.id] = desk.kind === 'scalp' ? runScalpDesk(config, desk, { level: levels[desk.id], memory }) : runDesk(config, desk, { level: levels[desk.id], onLog });
  }
  return out;
}

/** An empty Forex & Gold result while the first research round runs. */
export function emptyScalp(config, desk, level) {
  return buildScalpResult(config, desk, { meta: { round: 0, ranAt: null, variantsTested: 0, genomes: 0, splits: SPLITS, holdoutStart: SPLITS.holdout, markets: desk.markets, costs: desk.costs }, leaderboard: [], newPicks: [], candidates: [], genomes: [], log: [] }, level ?? desk.defaultLevel);
}

/** Re-run only the paper account at a new risk level (cheap: no re-evolution). */
export function repaper(config, deskId, deskResult, level) {
  const desk = config.trading.desks.find((d) => d.id === deskId);
  if (desk.kind === 'scalp') return replay(config, desk, tradesOf(desk, deskResult.leaderboard.filter((c) => c.promotable), SPLITS.holdout), { level, equity0: deskResult.equityZar, fromDate: SPLITS.holdout });
  return runPaper(deskConfig(config, desk), desk, deskResult.leaderboard, deskResult.meta.holdoutStart, leverageFor(config, level));
}
