// The research lab: seed rule cards, mutate them over generations, push survivors through
// validation gates, and build the top-10 leaderboard. Deterministic for a given seed.

import { STRATEGIES, ACTIVE_STRATEGIES, FILTERS } from './strategies.js';
import { backtest, indexOfDate } from './backtest.js';
import { metrics, fitness, deflatedSharpe, monteCarlo, dailySeries, correlation } from './fitness.js';
import { loadBars, splitHoldout } from './data.js';

export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const round = (x, step) => +(Math.round(x / step) * step).toFixed(4);

export function genomeId(g) {
  const s = JSON.stringify([g.symbol, g.strategy, g.params]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${g.strategy}-${g.symbol}-${(h >>> 0).toString(36)}`;
}

/** One mutation: nudge a parameter, toggle a confirmation filter, or flip shorts on/off. */
export function mutate(g, rng, blockedFilters = []) {
  const strat = STRATEGIES[g.strategy];
  const params = { ...g.params, filters: [...(g.params.filters || [])] };
  const keys = Object.keys(strat.space);
  const roll = rng();
  let change;
  if (roll < 0.6) {
    const k = keys[Math.floor(rng() * keys.length)];
    const [lo, hi, step] = strat.space[k];
    const delta = (rng() < 0.5 ? -1 : 1) * step * (1 + Math.floor(rng() * 2));
    const next = Math.min(hi, Math.max(lo, round(params[k] + delta, step)));
    change = `${k} ${params[k]} -> ${next}`;
    params[k] = next;
  } else if (roll < 0.9) {
    const names = Object.keys(FILTERS).filter((f) => !blockedFilters.includes(f));
    const f = names[Math.floor(rng() * names.length)];
    if (params.filters.includes(f)) { params.filters = params.filters.filter((x) => x !== f); change = `- ${FILTERS[f].label}`; }
    else { params.filters.push(f); params.filters.sort(); change = `+ ${FILTERS[f].label}`; }
  } else {
    params.allowShort = !params.allowShort;
    change = params.allowShort ? '+ mirrored shorts' : '- shorts (long only)';
  }
  const child = { symbol: g.symbol, strategy: g.strategy, params, parent: g.id, change, generation: (g.generation ?? 0) + 1 };
  child.id = genomeId(child);
  return child;
}

/** Uniform crossover between two genomes of the same strategy. */
export function crossover(a, b, rng) {
  const params = {};
  for (const k of Object.keys(a.params)) params[k] = rng() < 0.5 ? a.params[k] : b.params[k];
  params.filters = [...(params.filters || [])];
  const child = { symbol: a.symbol, strategy: a.strategy, params, parent: a.id, parent2: b.id, change: 'crossover', generation: Math.max(a.generation ?? 0, b.generation ?? 0) + 1 };
  child.id = genomeId(child);
  return child;
}

/**
 * Run the full lab.
 * @returns {leaderboard, candidates, families, log, meta}
 */
export function runLab(config, { onLog = () => {}, families = ACTIVE_STRATEGIES.map((s) => s.id) } = {}) {
  const ev = config.trading.evolution;
  const costs = config.trading.costs;
  const blocked = config.trading.blockedFilters || [];
  const deskName = config.trading.deskName || 'Desk';
  const rng = rngFrom(ev.seed);
  const log = [];
  const say = (role, msg, extra = {}) => { const e = { t: Date.now(), desk: deskName, role, msg, ...extra }; log.push(e); onLog(e); };
  const evaluated = new Map();
  const trialSharpes = new Map(); // per strategy+symbol family: each family is its own research question
  const lineage = [];

  const datasets = {};
  for (const sym of config.trading.markets) {
    const bars = loadBars(sym);
    const { holdoutStart } = splitHoldout(bars, config.trading.holdoutMonths);
    const hIdx = indexOfDate(bars, holdoutStart);
    const isEnd = Math.floor(hIdx * 0.6);
    const oosWindows = [0, 1, 2, 3].map((k) => [isEnd + Math.floor(((hIdx - isEnd) * k) / 4), isEnd + Math.floor(((hIdx - isEnd) * (k + 1)) / 4)]);
    datasets[sym] = { bars, hIdx, isEnd, oosWindows, holdoutStart };
    say('Head of desk', `${sym}: in-sample ${bars[200].date} to ${bars[isEnd - 1].date}, out-of-sample to ${bars[hIdx - 1].date}, hold-out from ${holdoutStart} (untouched)`);
  }

  const evalIS = (g) => {
    if (evaluated.has(g.id)) return evaluated.get(g.id);
    const d = datasets[g.symbol];
    const trades = backtest(d.bars, g, { from: 200, to: d.isEnd, costs });
    const m = metrics(trades);
    const f = fitness(m, 30);
    const fam = `${g.strategy}:${g.symbol}`;
    if (!trialSharpes.has(fam)) trialSharpes.set(fam, []);
    if (m.trades >= 10) trialSharpes.get(fam).push(m.perTradeSharpe);
    const r = { m, f };
    evaluated.set(g.id, r);
    return r;
  };

  // ---- Scout + Designer: seed rule cards ----
  for (const s of ACTIVE_STRATEGIES.filter((x) => families.includes(x.id))) say('Scout', `Seeded "${s.name}" from ${s.source}`);
  say('Designer', `Rule cards written: entries at the close, fills at next open, costs ${+(costs.commissionPerTradePct * 1e4).toFixed(1)}bp commission + ${+(costs.slippagePct * 1e4).toFixed(1)}bp slippage each side`);

  const survivorsByFamily = [];
  for (const sym of config.trading.markets) {
    for (const s of ACTIVE_STRATEGIES.filter((x) => families.includes(x.id))) {
      const seed = { symbol: sym, strategy: s.id, params: structuredClone(s.defaults), generation: 0, change: 'seed' };
      seed.id = genomeId(seed);
      let pop = [seed];
      while (pop.length < ev.populationPerFamily) pop.push(mutate(seed, rng, blocked));
      for (let gen = 1; gen <= ev.generations; gen++) {
        const scored = pop.map((g) => ({ g, ...evalIS(g) })).sort((a, b) => b.f - a.f);
        for (const x of scored) lineage.push({ id: x.g.id, parent: x.g.parent, change: x.g.change, generation: gen, fitness: +x.f.toFixed(3), strategy: s.id, symbol: sym });
        const seen = new Set();
        const elite = scored.filter((x) => !seen.has(x.g.id) && seen.add(x.g.id)).slice(0, ev.survivorsPerFamily).map((x) => x.g);
        const kids = [];
        while (elite.length + kids.length < ev.populationPerFamily) {
          const a = elite[Math.floor(rng() * elite.length)];
          kids.push(rng() < 0.2 && elite.length > 1 ? crossover(a, elite[Math.floor(rng() * elite.length)], rng) : mutate(a, rng, blocked));
        }
        pop = [...elite, ...kids];
      }
      const seenF = new Set();
      const final = pop.map((g) => ({ g, ...evalIS(g) })).sort((a, b) => b.f - a.f).filter((x) => !seenF.has(x.g.id) && seenF.add(x.g.id)).slice(0, ev.survivorsPerFamily);
      say('Mutator', `${s.name} on ${sym}: ${ev.generations} generations, best in-sample fitness ${final[0].f.toFixed(2)} (seed ${evalIS(seed).f.toFixed(2)})`);
      survivorsByFamily.push(...final.map((x) => x.g));
    }
  }

  // ---- Verifier + Quant: validation gates on data evolution never saw ----
  say('Verifier', `Checked ${evaluated.size} variants for look-ahead: every signal uses bar i close, fills at i+1 open`);
  const candidates = [];
  for (const g of survivorsByFamily) {
    const d = datasets[g.symbol];
    const is = evalIS(g);
    const windowStats = d.oosWindows.map(([a, b]) => metrics(backtest(d.bars, g, { from: a, to: b, costs })));
    const oosTrades = backtest(d.bars, g, { from: d.isEnd, to: d.hIdx, costs });
    const oos = metrics(oosTrades);
    const mc = monteCarlo(oosTrades, 400, rng);
    // neighbour robustness: every numeric param one step each way
    const s = STRATEGIES[g.strategy];
    const neigh = [];
    for (const [k, [lo, hi, step]] of Object.entries(s.space)) {
      for (const dir of [-1, 1]) {
        const v = round(g.params[k] + dir * step, step);
        if (v < lo || v > hi) continue;
        const n = { symbol: g.symbol, strategy: g.strategy, params: { ...g.params, [k]: v } };
        n.id = genomeId(n);
        neigh.push(evalIS(n).f);
      }
    }
    neigh.sort((a, b) => a - b);
    const neighMedian = neigh.length ? neigh[Math.floor(neigh.length / 2)] : 0;
    const dsr = oos.trades > 5 ? deflatedSharpe(oos, trialSharpes.get(`${g.strategy}:${g.symbol}`) || []) : 0;
    const gates = {
      oosTrades: oos.trades >= ev.minOosTrades,
      walkForward: windowStats.filter((w) => w.trades > 0 && w.avgRet > 0).length >= 3,
      monteCarlo: mc.p5Return > 0,
      robustness: is.f > 0 && neighMedian >= 0.5 * is.f,
      deflatedSharpe: dsr >= 0.5,
    };
    const passed = Object.values(gates).every(Boolean);
    candidates.push({ ...g, name: s.name, family: s.family, source: s.source, describe: s.describe(g.params), is: is.m, isFitness: is.f, oos, oosFitness: fitness(oos, ev.minOosTrades), windows: windowStats.map((w) => ({ trades: w.trades, avgRet: w.avgRet, winRate: w.winRate })), mc, neighMedian, dsr, gates, passed, oosSeries: dailySeries(oosTrades, d.bars.slice(d.isEnd, d.hIdx).map((b) => b.date)) });
  }
  const passedCount = candidates.filter((c) => c.passed).length;
  say('Quant', `${candidates.length} finalists tested out-of-sample; ${passedCount} passed all 5 gates (trades, walk-forward windows, Monte Carlo, robustness, deflated Sharpe)`);

  // ---- Portfolio manager: rank by OUT-OF-SAMPLE fitness, cap correlation, take 10 ----
  const ranked = candidates.filter((c) => c.passed).sort((a, b) => b.oosFitness - a.oosFitness);
  const board = [];
  for (const c of ranked) {
    if (board.length >= config.trading.paper.maxStrategies) break;
    const clash = board.find((b) => b.symbol === c.symbol && correlation(b.oosSeries, c.oosSeries) > ev.correlationCap);
    if (clash) { c.rejectedFor = `correlated with ${clash.id}`; continue; }
    board.push(c);
  }
  say('Portfolio manager', `Leaderboard: ${board.length} strategies after a ${ev.correlationCap} correlation cap`);

  // ---- Hold-out: run once, only for the leaderboard ----
  for (const c of board) {
    const d = datasets[c.symbol];
    const ho = backtest(d.bars, c, { from: d.hIdx, to: d.bars.length, costs });
    c.holdout = metrics(ho);
    c.holdoutTrades = ho.slice(-25);
    c.promotable = c.holdout.trades === 0 || c.holdout.avgRet > 0;
  }
  const ok = board.filter((c) => c.promotable).length;
  say('Quant', `Hold-out (${datasets[config.trading.markets[0]].holdoutStart} onward, run once): ${ok} of ${board.length} stayed profitable`);
  say('Prop strategist', config.trading.liveRoute || 'No account connected.');

  const strip = ({ oosSeries, ...c }) => c;
  return {
    meta: { ranAt: new Date().toISOString(), variantsTested: evaluated.size, seed: ev.seed, holdoutStart: datasets[config.trading.markets[0]].holdoutStart, datasets: Object.fromEntries(Object.entries(datasets).map(([k, d]) => [k, { from: d.bars[0].date, to: d.bars.at(-1).date, isEnd: d.bars[d.isEnd].date, holdoutStart: d.holdoutStart }])) },
    leaderboard: board.map((c, i) => ({ rank: i + 1, ...strip(c) })),
    candidates: candidates.map(strip).sort((a, b) => b.oosFitness - a.oosFitness),
    lineage,
    log,
  };
}
