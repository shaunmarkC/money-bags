// The Forex & Gold evolution lab (5-minute bars, 5 years of data).
// One "round" = every card on every symbol: seed -> mutate/tune over generations -> validation gates
// on data evolution never saw -> a hold-out run once -> the leaderboard.
// Every genome is recorded with who built it, how it scored and, if it died, who killed it and why.
// The pod LEARNS between rounds (state/lab5-memory.json):
//   - Mutator and Tuner keep a win rate per parameter they touch and pick the ones that have worked
//   - Designer gives more of the population to card/symbol families that have produced survivors,
//     and re-seeds each round from the best genomes so far (it builds on past winners)
//   - every agent gains XP and levels up from strategies built, survivors and leaderboard places

import { load5m, indexAt, dateOf, INSTRUMENTS } from './data5m.js';
import { STRATS5, STRAT_LIST, spaceOf, defaultsOf, COMMON_SPACE } from './strategies5m.js';
import { backtest5m, metricsR, fitness5, dailyR } from './backtest5m.js';
import { rngFrom } from '../evolution.js';
import { correlation } from '../fitness.js';

export const POD = {
  scout: { id: 'ws-scout', name: 'Scout', does: 'finds ideas' },
  designer: { id: 'ws-designer', name: 'Designer', does: 'writes seed rule cards' },
  mutator: { id: 'ws-mutator', name: 'Mutator', does: 'evolves entry rules' },
  tuner: { id: 'ws-tuner', name: 'Tuner', does: 'works the stop loss and take profit' },
  verifier: { id: 'ws-verifier', name: 'Verifier', does: 'kills anything that fails the gates' },
  quant: { id: 'ws-quant', name: 'Quant', does: 'runs the hold-out and builds the board' },
};
const MGMT = new Set(Object.keys(COMMON_SPACE));

export const SPLITS = { start: '2021-11-01', oos: '2024-05-01', holdout: '2025-11-01' };

export function emptyMemory() {
  const agents = Object.fromEntries(Object.values(POD).map((a) => [a.id, { built: 0, survived: 0, board: 0, died: 0, killed: 0, bestFitness: null, xp: 0, level: 1, lessons: [] }]));
  return { round: 0, agents, paramStats: {}, families: {}, hallOfFame: [], graveyard: [], history: [], banned: [] };
}

const round2 = (x, step) => +(Math.round(x / step) * step).toFixed(4);
function gid(g) {
  const s = JSON.stringify([g.symbol, g.strategy, g.params]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${g.strategy}-${g.symbol}-${(h >>> 0).toString(36)}`;
}
const levelOf = (xp) => 1 + Math.floor(Math.sqrt(xp / 15));

/** Pick a parameter to change, weighted by how often changing it has helped this agent before. */
function pickParam(keys, stats, rng) {
  const w = keys.map((k) => { const s = stats[k] || { tries: 0, wins: 0 }; return (s.wins + 1) / (s.tries + 2); });
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < keys.length; i++) { r -= w[i]; if (r <= 0) return keys[i]; }
  return keys.at(-1);
}

function mutate5(g, rng, mem, who) {
  const space = spaceOf(g.strategy);
  const keys = Object.keys(space).filter((k) => (who === POD.tuner.id ? MGMT.has(k) : !MGMT.has(k)));
  const stats = (mem.paramStats[who] ||= {});
  const k = pickParam(keys, stats, rng);
  const [lo, hi, step] = space[k];
  const params = { ...g.params };
  const delta = (rng() < 0.5 ? -1 : 1) * step * (1 + Math.floor(rng() * 2));
  params[k] = Math.min(hi, Math.max(lo, round2(params[k] + delta, step)));
  const child = { symbol: g.symbol, strategy: g.strategy, params, parent: g.id, change: `${k} ${g.params[k]} → ${params[k]}`, param: k, generation: (g.generation ?? 0) + 1, builtBy: who };
  child.id = gid(child);
  return child;
}

function crossover5(a, b, rng) {
  const params = {};
  for (const k of Object.keys(a.params)) params[k] = rng() < 0.5 ? a.params[k] : b.params[k];
  const child = { symbol: a.symbol, strategy: a.strategy, params, parent: a.id, parent2: b.id, change: 'crossover of two survivors', param: 'crossover', generation: Math.max(a.generation, b.generation) + 1, builtBy: POD.mutator.id };
  child.id = gid(child);
  return child;
}

function mcP5(trades, rng, runs = 300) {
  if (trades.length < 10) return -1;
  const out = [];
  for (let k = 0; k < runs; k++) { let s = 0; for (let j = 0; j < trades.length; j++) s += trades[Math.floor(rng() * trades.length)].R; out.push(s); }
  out.sort((a, b) => a - b);
  return out[Math.floor(runs * 0.05)];
}

const slimM = (m) => ({ trades: m.trades, winRate: +m.winRate.toFixed(3), expR: +m.expR.toFixed(3), sumR: +m.sumR.toFixed(1), pf: +m.pf.toFixed(2), tstat: +m.tstat.toFixed(2), maxDdR: +m.maxDdR.toFixed(1), rPerYear: +m.rPerYear.toFixed(1), tradesPerWeek: +m.tradesPerWeek.toFixed(1), avgMinutes: Math.round(m.avgBars * 5) });

/**
 * Run one research round.
 * @param config  world config (uses the fx desk: markets, costs, evolution settings)
 * @param memory  the pod's memory from earlier rounds (mutated and returned)
 * @param opts    { onProgress(snapshot), markets, strategies, quick }
 */
export function runRound5(config, memory = emptyMemory(), opts = {}) {
  const desk = config.trading.desks.find((d) => d.kind === 'scalp');
  const ev = { generations: 5, basePop: 8, survivors: 3, minOosTrades: 80, correlationCap: 0.6, maxPerSymbol: 2, ...(desk.evolution || {}) };
  const markets = opts.markets || desk.markets;
  const cards = (opts.strategies || STRAT_LIST.map((s) => s.id));
  const costs = desk.costs;
  const round = ++memory.round;
  const rng = rngFrom((ev.seed ?? 42) + round * 7919);
  const log = [];
  const say = (agentId, msg) => { const a = Object.values(POD).find((x) => x.id === agentId); log.push({ t: Date.now(), role: a?.name || agentId, agent: agentId, msg }); };
  const genomes = new Map(); // id -> record
  const evaluated = new Map();
  const A = (id) => memory.agents[id] ||= { built: 0, survived: 0, board: 0, died: 0, killed: 0, bestFitness: null, xp: 0, level: 1, lessons: [] };

  const data = {};
  for (const sym of markets) {
    const d = load5m(sym);
    const s = indexAt(d, SPLITS.start), o = indexAt(d, SPLITS.oos), h = indexAt(d, SPLITS.holdout);
    const w = [0, 1, 2].map((k) => [o + Math.floor(((h - o) * k) / 3), o + Math.floor(((h - o) * (k + 1)) / 3)]);
    data[sym] = { d, s, o, h, w, yrsIS: (d.t[o] - d.t[s]) / 31557600, yrsOOS: (d.t[h - 1] - d.t[o]) / 31557600, yrsHO: (d.t[d.n - 1] - d.t[h]) / 31557600 };
  }
  const first = data[markets[0]];
  say(POD.scout.id, `Round ${round}: ${cards.length} cards x ${markets.length} markets on 5-minute bars. In-sample ${SPLITS.start} to ${SPLITS.oos}, out-of-sample to ${SPLITS.holdout}, hold-out ${SPLITS.holdout} to ${dateOf(first.d, first.d.n - 1)} (untouched until the board is built)`);
  say(POD.verifier.id, `Costs on every trade: real Dukascopy spread per bar x${costs.spreadMult}, $${costs.commUsdPerLotSide}/lot/side commission, ${costs.slipPips} pip slippage on stops; stop fills first when a bar hits both`);

  const evalIS = (g) => {
    if (evaluated.has(g.id)) return evaluated.get(g.id);
    const x = data[g.symbol];
    const m = metricsR(backtest5m(x.d, g, { from: x.s, to: x.o, costs }), x.yrsIS);
    const r = { m, f: fitness5(m, ev.minOosTrades) };
    evaluated.set(g.id, r);
    return r;
  };
  const record = (g, extra = {}) => {
    let rec = genomes.get(g.id);
    if (!rec) {
      rec = { id: g.id, strategy: g.strategy, name: STRATS5[g.strategy].name, symbol: g.symbol, params: g.params, describe: STRATS5[g.strategy].describe(g.params), generation: g.generation, parent: g.parent || null, change: g.change, param: g.param || null, builtBy: g.builtBy, round, status: 'testing', is: null, fitness: null };
      genomes.set(g.id, rec);
      A(g.builtBy).built++;
    }
    return Object.assign(rec, extra);
  };
  const revive = (rec) => { if (rec.status === 'died' && rec.diedAt !== 'validation' && rec.diedAt !== 'hold-out' && rec.diedAt !== 'dedupe') { A(rec.builtBy).died--; A(rec.killedBy).killed--; Object.assign(rec, { status: 'testing', killedBy: undefined, cause: undefined, diedAt: undefined }); } };
  const kill = (rec, by, cause, gen) => { if (rec.status === 'testing' || rec.status === 'survivor') { rec.status = 'died'; rec.killedBy = by; rec.cause = cause; rec.diedAt = gen; A(rec.builtBy).died++; A(by).killed++; } };

  const finalists = [];
  const snapshot = (phase, extra = {}) => opts.onProgress?.({ round, phase, tested: evaluated.size, genomes: genomes.size, testing: [...genomes.values()].filter((r) => r.status === 'testing').slice(-24).map(slimRec), ...extra });

  for (const sym of markets) {
    for (const card of cards) {
      const fam = `${card}:${sym}`;
      const fm = memory.families[fam] ||= { rounds: 0, survivors: 0, onBoard: 0, bestOosR: null, deadRounds: 0 };
      fm.rounds++;
      // Designer: more population for families that have produced survivors before; less for repeat failures
      const pop = Math.max(4, ev.basePop + (fm.survivors > 0 ? 4 : 0) - Math.min(4, fm.deadRounds * 2));
      const seed = { symbol: sym, strategy: card, params: defaultsOf(card), generation: 0, change: 'seed rule card', builtBy: POD.designer.id };
      seed.id = gid(seed);
      let popl = [seed];
      // building on past winners: re-seed from the best earlier genomes of this family
      memory.banned ||= [];
      for (const h of memory.hallOfFame.filter((x) => x.strategy === card && x.symbol === sym && !memory.banned.includes(x.id) && x.status !== 'died').slice(0, 2)) {
        const g = { symbol: sym, strategy: card, params: { ...defaultsOf(card), ...h.params }, generation: h.generation || 0, change: `carried over from round ${h.round} (${h.status})`, builtBy: POD.designer.id, parent: h.id };
        g.id = gid(g);
        if (!popl.find((p) => p.id === g.id)) popl.push(g);
      }
      while (popl.length < pop) popl.push(mutate5(popl[Math.floor(rng() * popl.length)], rng, memory, rng() < 0.5 ? POD.mutator.id : POD.tuner.id));
      for (const g of popl) record(g);
      for (let gen = 1; gen <= ev.generations; gen++) {
        const scored = popl.map((g) => { const r = evalIS(g); record(g, { is: slimM(r.m), fitness: +r.f.toFixed(3) }); return { g, ...r }; }).sort((a, b) => b.f - a.f);
        // learning signal: did the change beat its parent?
        for (const x of scored) {
          if (!x.g.param || x.g.learned) continue;
          x.g.learned = true;
          const parent = x.g.parent && evaluated.get(x.g.parent);
          if (!parent) continue;
          const st = ((memory.paramStats[x.g.builtBy] ||= {})[x.g.param] ||= { tries: 0, wins: 0 });
          st.tries++; if (x.f > parent.f) st.wins++;
        }
        const seen = new Set();
        const elite = scored.filter((x) => !seen.has(x.g.id) && seen.add(x.g.id)).slice(0, ev.survivors).map((x) => x.g);
        for (const g of elite) revive(genomes.get(g.id));
        for (const x of scored) if (!elite.includes(x.g)) kill(genomes.get(x.g.id), POD.mutator.id, `out-competed in generation ${gen} (fitness ${x.f.toFixed(2)})`, gen);
        if (gen === ev.generations) { popl = elite; break; }
        const kids = [];
        while (elite.length + kids.length < pop) {
          const a = elite[Math.floor(rng() * elite.length)];
          const r = rng();
          kids.push(r < 0.15 && elite.length > 1 ? crossover5(a, elite[Math.floor(rng() * elite.length)], rng) : mutate5(a, rng, memory, r < 0.575 ? POD.mutator.id : POD.tuner.id));
        }
        for (const k of kids) revive(record(k));
        popl = [...elite, ...kids];
      }
      const sigs = new Set();
      for (const g of popl) {
        const rec = genomes.get(g.id), m = evalIS(g).m, sig = `${m.trades}:${m.sumR.toFixed(3)}`;
        if (sigs.has(sig)) { kill(rec, POD.verifier.id, 'duplicate: trades exactly like another finalist', 'dedupe'); continue; }
        sigs.add(sig);
        if (rec.status === 'testing') rec.status = 'survivor';
        finalists.push(g);
      }
      say(POD.mutator.id, `${STRATS5[card].name} on ${sym}: best in-sample fitness ${evalIS(popl[0]).f.toFixed(2)} (seed ${evalIS(seed).f.toFixed(2)}), population ${pop}`);
      snapshot('evolving', { family: fam });
    }
  }

  // ---- Verifier: validation gates on out-of-sample data ----
  const candidates = [];
  for (const g of finalists) {
    const x = data[g.symbol], rec = genomes.get(g.id), is = evalIS(g);
    const oosTrades = backtest5m(x.d, g, { from: x.o, to: x.h, costs });
    const oos = metricsR(oosTrades, x.yrsOOS);
    const windows = x.w.map(([a, b]) => metricsR(backtest5m(x.d, g, { from: a, to: b, costs }), x.yrsOOS / 3));
    const space = spaceOf(g.strategy);
    const neigh = [];
    for (const [k, [lo, hi, step]] of Object.entries(space)) for (const dir of [-1, 1]) {
      const v = round2(g.params[k] + dir * step, step);
      if (v < lo || v > hi) continue;
      const n = { symbol: g.symbol, strategy: g.strategy, params: { ...g.params, [k]: v } }; n.id = gid(n);
      neigh.push(evalIS(n).f);
    }
    neigh.sort((a, b) => a - b);
    const neighMedian = neigh.length ? neigh[Math.floor(neigh.length / 2)] : 0;
    const gates = {
      oosTrades: oos.trades >= ev.minOosTrades,
      edge: oos.expR > 0 && oos.pf >= 1.1,
      walkForward: windows.filter((w) => w.sumR > 0).length >= 2,
      monteCarlo: mcP5(oosTrades, rng) > 0,
      robustness: is.f > 0 && neighMedian >= 0.5 * is.f,
    };
    const passed = Object.values(gates).every(Boolean);
    Object.assign(rec, { oos: slimM(oos), windows: windows.map((w) => +w.sumR.toFixed(1)), gates, passed, neighMedian: +neighMedian.toFixed(2) });
    if (!passed) {
      const failed = Object.entries(gates).filter(([, v]) => !v).map(([k]) => GATE_LABEL[k]);
      kill(rec, POD.verifier.id, `failed ${failed.join(', ')}`, 'validation');
    } else { A(rec.builtBy).survived++; }
    candidates.push({ g, rec, oosTrades });
  }
  const passedN = candidates.filter((c) => c.rec.passed).length;
  say(POD.verifier.id, `${candidates.length} finalists tested out-of-sample; ${passedN} passed all 5 gates`);

  // ---- Quant: rank by out-of-sample R per year, cap correlation and per-symbol count, then hold-out once ----
  const ranked = candidates.filter((c) => c.rec.passed).sort((a, b) => b.rec.oos.rPerYear * Math.min(1, b.rec.oos.tstat / 3) - a.rec.oos.rPerYear * Math.min(1, a.rec.oos.tstat / 3));
  const board = [];
  const oosDays = (() => { const x = first; const s = new Set(); for (let i = x.o; i < x.h; i++) s.add(x.d.day[i]); return [...s]; })();
  for (const c of ranked) {
    if (board.length >= (config.trading.paper.maxStrategies || 4)) { c.rec.status = 'benched'; c.rec.cause = 'passed, but the board was full'; continue; }
    if (board.filter((b) => b.g.symbol === c.g.symbol).length >= ev.maxPerSymbol) { c.rec.status = 'benched'; c.rec.cause = `passed, but ${c.g.symbol} already has ${ev.maxPerSymbol} on the board`; continue; }
    const sr = dailyR(c.oosTrades, oosDays);
    const clash = board.find((b) => correlation(b.series, sr) > ev.correlationCap);
    if (clash) { c.rec.status = 'benched'; c.rec.cause = `too similar to ${clash.rec.name} on ${clash.g.symbol}`; continue; }
    c.series = sr;
    board.push(c);
  }
  for (const c of board) {
    const x = data[c.g.symbol];
    const ho = metricsR(backtest5m(x.d, c.g, { from: x.h, to: x.d.n, costs }), x.yrsHO);
    c.rec.holdout = slimM(ho);
    c.rec.promotable = ho.trades >= 10 && ho.sumR > 0;
    if (c.rec.promotable) { c.rec.status = 'board'; A(c.rec.builtBy).board++; }
    else memory.banned.push(c.rec.id), kill(c.rec, POD.quant.id, `lost money on the hold-out (${ho.sumR.toFixed(1)}R over ${ho.trades} trades)`, 'hold-out');
  }
  const fresh = board.filter((c) => c.rec.promotable);
  say(POD.quant.id, `New picks: ${board.length} from ${passedN} survivors; ${fresh.length} also made money on the untouched hold-out`);
  // the live board carries over between rounds: champions stay until a better challenger replaces them
  memory.liveBoard ||= memory.hallOfFame.filter((x) => x.status === 'board');
  const pool = [...memory.liveBoard.filter((x) => !memory.banned.includes(x.id)), ...fresh.map((c) => slimRec(c.rec))]
    .filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i)
    .sort((a, b) => b.oos.rPerYear * Math.min(1, b.oos.tstat / 3) - a.oos.rPerYear * Math.min(1, a.oos.tstat / 3));
  const liveBoard = [];
  for (const x of pool) {
    if (liveBoard.length >= (config.trading.paper.maxStrategies || 4)) break;
    if (liveBoard.filter((y) => y.symbol === x.symbol).length >= ev.maxPerSymbol) continue;
    liveBoard.push({ ...x, status: 'board', promotable: true, sinceRound: x.sinceRound ?? x.round });
  }
  const dropped = memory.liveBoard.filter((x) => !liveBoard.find((y) => y.id === x.id));
  for (const x of dropped) say(POD.quant.id, `${x.name} on ${x.symbol} (round ${x.round}) replaced by a stronger challenger`);
  memory.liveBoard = liveBoard;
  const live = liveBoard;
  say(POD.quant.id, `Live board: ${live.length} strateg${live.length === 1 ? 'y' : 'ies'} on paper${live.length ? `: ${live.map((x) => `${x.name} on ${x.symbol}`).join(', ')}` : '. Desk stays flat in cash until one survives costs and the hold-out'}`);

  // ---- learning: families, XP, lessons, hall of fame ----
  for (const sym of markets) for (const card of cards) {
    const fm = memory.families[`${card}:${sym}`];
    const recs = [...genomes.values()].filter((r) => r.symbol === sym && r.strategy === card);
    const surv = recs.filter((r) => r.passed).length;
    fm.survivors += surv; fm.onBoard += recs.filter((r) => r.status === 'board').length;
    if (!surv) fm.deadRounds++; else fm.deadRounds = 0;
    const best = recs.filter((r) => r.oos).sort((a, b) => b.oos.rPerYear - a.oos.rPerYear)[0];
    if (best && (fm.bestOosR == null || best.oos.rPerYear > fm.bestOosR)) fm.bestOosR = best.oos.rPerYear;
  }
  for (const rec of genomes.values()) {
    const a = A(rec.builtBy);
    if (rec.fitness != null && (a.bestFitness == null || rec.fitness > a.bestFitness)) a.bestFitness = rec.fitness;
  }
  for (const [id, a] of Object.entries(memory.agents)) { a.xp = a.built + 10 * a.survived + 40 * a.board + (id === POD.verifier.id || id === POD.quant.id ? 2 * a.killed : 0); a.level = levelOf(a.xp); }
  writeLessons(memory);
  const top = [...genomes.values()].filter((r) => r.oos).sort((a, b) => (b.passed - a.passed) || b.oos.rPerYear - a.oos.rPerYear).slice(0, 12);
  memory.hallOfFame = [...top.map(slimRec), ...memory.hallOfFame].filter((r) => !memory.banned.includes(r.id)).filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i).sort((a, b) => ((b.status === 'board') - (a.status === 'board')) || ((b.oos?.rPerYear ?? -99) - (a.oos?.rPerYear ?? -99))).slice(0, 40);
  const dead = [...genomes.values()].filter((r) => r.status === 'died');
  memory.graveyard = [...dead.filter((r) => r.diedAt === 'validation' || r.diedAt === 'hold-out').map(slimRec), ...memory.graveyard].slice(0, 400);
  memory.history.push({ round, at: new Date().toISOString(), tested: evaluated.size, genomes: genomes.size, finalists: candidates.length, passed: passedN, board: board.length, live: live.length, liveIds: live.map((x) => x.id), bestOosRPerYear: ranked[0]?.rec.oos.rPerYear ?? null });
  memory.history = memory.history.slice(-50);
  snapshot('done');

  return {
    meta: { round, ranAt: new Date().toISOString(), variantsTested: evaluated.size, genomes: genomes.size, splits: SPLITS, holdoutStart: SPLITS.holdout, dataTo: dateOf(first.d, first.d.n - 1), markets, costs },
    leaderboard: live.map((x, i) => ({ rank: i + 1, ...x })),
    newPicks: board.map((c) => slimRec(c.rec)),
    candidates: candidates.map((c) => slimRec(c.rec)).sort((a, b) => (b.passed - a.passed) || b.oos.rPerYear - a.oos.rPerYear),
    genomes: [...genomes.values()].map(slimRec),
    log,
  };
}

const GATE_LABEL = { oosTrades: 'enough out-of-sample trades', edge: 'positive edge after costs (PF 1.1+)', walkForward: '2 of 3 walk-forward windows', monteCarlo: 'Monte Carlo 5th percentile', robustness: 'neighbour robustness' };
export const GATES5 = GATE_LABEL;

function slimRec(r) {
  const { learned, ...x } = r;
  return x;
}

function writeLessons(memory) {
  const L = (id) => memory.agents[id].lessons = [];
  for (const id of [POD.mutator.id, POD.tuner.id]) {
    const st = memory.paramStats[id] || {};
    const rows = Object.entries(st).filter(([, s]) => s.tries >= 4).map(([k, s]) => ({ k, r: s.wins / s.tries, ...s })).sort((a, b) => b.r - a.r);
    const ls = L(id);
    for (const x of rows.slice(0, 2)) ls.push(`Changing ${x.k} helped ${x.wins} of ${x.tries} times, so I try it more`);
    for (const x of rows.slice(-1)) if (rows.length > 2) ls.push(`Changing ${x.k} rarely helps (${x.wins} of ${x.tries}), so I try it less`);
  }
  const fams = Object.entries(memory.families);
  const good = fams.filter(([, f]) => f.survivors > 0).sort((a, b) => (b[1].bestOosR ?? -99) - (a[1].bestOosR ?? -99));
  const bad = fams.filter(([, f]) => f.deadRounds >= 1 && f.survivors === 0);
  const ds = L(POD.designer.id);
  for (const [k, f] of good.slice(0, 3)) ds.push(`${label(k)} has produced ${f.survivors} survivor(s): bigger population next round`);
  if (bad.length) ds.push(`${bad.length} card/market pairs have never survived costs: smaller population, still re-tested each round`);
  const sc = L(POD.scout.id);
  const byCard = {};
  for (const [k, f] of fams) { const c = k.split(':')[0]; (byCard[c] ||= { s: 0, r: 0 }); byCard[c].s += f.survivors; byCard[c].r += f.rounds; }
  const cards = Object.entries(byCard).sort((a, b) => b[1].s - a[1].s);
  if (cards[0]) sc.push(`Best idea family so far: ${STRATS5[cards[0][0]]?.name} (${cards[0][1].s} survivors)`);
  if (cards.at(-1) && cards.at(-1)[1].s === 0) sc.push(`${STRATS5[cards.at(-1)[0]]?.name} has never survived costs on 5m: looking for a better version`);
  const vf = L(POD.verifier.id);
  vf.push(`Killed ${memory.agents[POD.verifier.id].killed} strategies at the gates so far. Costs are the main killer on 5-minute bars`);
  const q = L(POD.quant.id);
  q.push(`${memory.agents[POD.quant.id].killed} board picks failed the untouched hold-out and were killed`);
}
const label = (k) => { const [c, s] = k.split(':'); return `${STRATS5[c]?.name || c} on ${s}`; };
