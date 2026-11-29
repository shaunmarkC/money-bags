// View models for the dashboard. Nothing here ever includes a key value: the vault only exposes
// connected yes/no, and every string passes through redact() before it leaves the server.

import { redact } from '../security/redact.js';
import { DEPARTMENTS, WALL_STREET } from '../business/org.js';
import { effective } from './killswitch.js';
import { moneyForDay } from './reports.js';
import { PARKED_STRATEGIES } from '../trading/strategies.js';
import { goLiveChecklist } from '../trading/golive.js';
import { roadmap } from './roadmap.js';
import { POD, GATES5, SPLITS } from '../trading/scalp/lab5m.js';

const slimAgent = (a, st = {}, off = false) => ({ id: a.id, name: a.name, role: a.role, job: a.job, manager: !!a.manager, dept: a.dept, desk: a.desk, team: a.team, business: a.business, model: a.model, status: st.status || 'home', location: st.location || 'home', activity: st.activity || 'Off duty', chatWith: st.chatWith || null, working: st.status === 'working', off });

export function stateView(world) {
  const { config, store, agents, vault } = world;
  const s = store.get();
  const desks = world.desks();
  const st = (id) => s.agents[id];
  const today = moneyForDay(s, config, s.clock.day);
  const mtd = moneyForDay(s, config, null);
  const month = new Date().toISOString().slice(0, 7);
  const sp = s.spend[month] || { total: 0, byBusiness: {}, byCategory: {} };

  const buildings = [];
  buildings.push({ id: 'town-hall', name: 'Town Hall', kind: 'hall', label: 'Mayor + command center', people: agents.filter((a) => a.dept === 'command').map((a) => slimAgent(a, st(a.id) || (a.id === 'mayor' ? { status: 'working', location: 'desk', activity: 'Watching the town' } : undefined))) });
  for (const b of config.businesses) {
    buildings.push({ id: b.id, name: b.name, kind: b.empty ? 'plot' : 'business', plot: b.plot, color: b.color, tagline: b.tagline, niche: b.niche, empty: !!b.empty, switch: b.empty ? null : effective(s.killSwitches, 'business', b.id),
      today: today[b.id], mtd: mtd[b.id], departments: b.departments, revenueChannels: b.revenueChannels,
      people: agents.filter((a) => a.business === b.id).map((a) => slimAgent(a, st(a.id) || { status: 'working', location: 'desk', activity: 'Planning the week' })) });
  }
  for (const d of DEPARTMENTS) {
    buildings.push({ id: d.id, name: d.building, dept: d.name, kind: d.id === 'cyber' ? 'cyber' : d.id === 'rnd' ? 'rnd' : 'dept', blurb: d.blurb, tools: d.tools, people: agents.filter((a) => a.dept === d.id).map((a) => slimAgent(a, st(a.id))) });
  }
  buildings.push({ id: 'wall-street', name: 'Wall Street', kind: 'wallstreet', people: agents.filter((a) => a.dept === 'wall-street').map((a) => slimAgent(a, st(a.id))),
    desks: config.trading.desks.map((d) => ({ id: d.id, name: d.name, short: d.short, color: d.color, markets: d.markets, switch: effective(s.killSwitches, 'desk', d.id), level: s.risk.levels[d.id], live: s.desksLive?.[d.id] ? { ...s.desksLive[d.id], history: undefined } : null, equityZar: s.desksLive?.[d.id]?.equity ?? desks[d.id]?.equityZar, leaderboardSize: desks[d.id]?.leaderboard.length || 0 })) });
  buildings.push({ id: 'brain', name: 'The Brain', kind: 'brain', people: [] });

  return redact({
    mode: config.mode,
    currency: config.currency,
    clock: s.clock,
    projects: (s.projects || []).filter((p) => p.status === 'open').map((p) => ({ id: p.id, business: p.business, name: p.name, stage: p.stage, stages: p.stages.map(([d]) => d) })),
    posture: s.cyber?.posture || 'green',
    switches: s.killSwitches,
    risk: s.risk,
    buildings,
    bottomBar: {
      spendMonth: +sp.total.toFixed(2), spendCap: config.budget.monthlyTotalUsd,
      revenueToday: +Object.values(today).reduce((a, b) => a + b.revenue, 0).toFixed(2),
      revenueMonth: +Object.values(mtd).reduce((a, b) => a + b.revenue, 0).toFixed(2),
      working: Object.values(s.agents).filter((a) => a.status === 'working').length,
      agents: agents.length,
      approvals: s.approvals.filter((a) => a.status === 'pending').length,
      incidents: s.incidents.filter((i) => i.status === 'open').length,
      suspended: Object.keys(s.suspended || {}).length,
    },
    spend: { total: sp.total, byBusiness: sp.byBusiness, byCategory: sp.byCategory, caps: config.budget },
    approvals: s.approvals.filter((a) => a.status === 'pending').slice(-40).reverse().map(({ call, ...a }) => a),
    incidents: s.incidents.slice(-40).reverse(),
    suspended: s.suspended,
    reports: s.reports.slice(-80).reverse().map((r) => ({ id: r.id, type: r.type, day: r.day, at: r.at, title: r.title, from: r.from, fromRole: r.fromRole, summary: r.summary, narrative: r.narrative, live: r.live })),
    brain: s.brain.notes.slice(-40).reverse(),
    audit: s.audit.slice(-50).reverse(),
    vault: vault.status().map(({ id, label, usedBy, connected, lastUsed }) => ({ id, label, usedBy, connected, lastUsed })),
    decisionsLog: s.decisionsLog.slice(-30).reverse(),
    workOrders: s.workOrders.filter((w) => ['queued', 'in_progress', 'review', 'awaiting_approval', 'blocked'].includes(w.status)).slice(-60).map((w) => ({ id: w.id, title: w.title, business: w.business, desk: w.desk, dept: w.dept, status: w.status, assignee: w.assignee })),
  });
}

export function agentView(world, id) {
  const a = world.agents.find((x) => x.id === id);
  if (!a) return null;
  const s = world.store.get();
  const st = s.agents[id] || {};
  const wo = st.woId ? s.workOrders.find((w) => w.id === st.woId) : null;
  const mgr = world.agents.find((x) => x.id === a.reportsTo);
  return redact({
    ...slimAgent(a, st), tools: a.tools, reportsTo: mgr ? `${mgr.name} (${mgr.role})` : 'Shaun',
    suspended: s.suspended[id] || null,
    off: !!s.disabled?.[id],
    usage: usageOf(s, a),
    growth: growthOf(world, a, s),
    building: buildingOfAgent(a),
    task: wo ? { title: wo.title, business: wo.business, desk: wo.desk, progressPct: Math.round((wo.progress / wo.ticksNeeded) * 100), step: wo.steps[wo.stepIdx], steps: wo.steps, stepIdx: wo.stepIdx, history: wo.history, tainted: !!wo.tainted } : null,
    screen: (st.screen || []).slice(-25),
    doneToday: st.doneToday || [],
    toolCalls: s.audit.filter((e) => e.agent === id).slice(-12).reverse().map((e) => ({ at: e.t, tool: e.tool, outcome: e.outcome, reason: e.reason })),
  });
}

export function tradingView(world) {
  const { config, store } = world;
  const s = store.get();
  const desks = world.desks();
  const slim = (c) => ({ rank: c.rank, id: c.id, name: c.name, symbol: c.symbol, family: c.family, source: c.source, describe: c.describe, params: c.params, gates: c.gates, passed: c.passed, dsr: c.dsr, is: pick(c.is), oos: pick(c.oos), holdout: c.holdout ? pick(c.holdout) : null, promotable: c.promotable, windows: c.windows, mc: c.mc, rejectedFor: c.rejectedFor });
  const vaultOk = world.vault.status().find((v) => v.id === 'broker')?.connected || false;
  const lab = world.lab?.();
  return redact({
    broker: config.trading.broker,
    lab5: lab ? { running: lab.live.running, phase: lab.live.phase, round: lab.memory.round, nextAt: lab.live.nextAt, history: lab.memory.history.slice(-12) } : null,
    risk: { ...config.trading.risk, current: s.risk.levels },
    account: config.trading.account, currency: config.currency, goLiveRules: config.trading.goLive, propFirm: config.trading.propFirm,
    goLive: goLiveChecklist(config, s, desks, { brokerConnected: vaultOk }),
    paperRules: config.trading.paper,
    parked: PARKED_STRATEGIES.map((p) => ({ id: p.id, name: p.name, source: p.source, describe: p.describe() })),
    roles: WALL_STREET.roles, pod: WALL_STREET.pod,
    desks: config.trading.desks.map((d) => {
      const r = desks[d.id];
      if (d.kind === 'scalp') return {
        id: d.id, kind: 'scalp', name: d.name, short: d.short, color: d.color, markets: d.markets, costs: d.costs, liveRoute: d.liveRoute, instrument: d.instrument, timeframe: d.timeframe, limits: d.limits, riskLevels: d.riskLevels, lot: d.lot, focus: d.focus,
        equityZar: r.equityZar, sizing: r.sizing, switch: effective(s.killSwitches, 'desk', d.id), level: s.risk.levels[d.id],
        meta: r.meta, leaderboard: r.leaderboard, candidates: (r.candidates || []).slice(0, 30), candidateCount: r.candidates?.length || 0, passedCount: (r.candidates || []).filter((c) => c.passed).length,
        paper: { ...r.paper, exitDates: undefined, curve: r.paper.curve.filter((_, i, arr) => i % Math.ceil(arr.length / 300) === 0 || i === arr.length - 1) },
        projections: r.projections, live: s.desksLive?.[d.id] || null, log: (r.log || []).slice(-40), gates: GATES5, splits: SPLITS,
      };
      return { parked: d.parked, parkedNote: d.parkedNote,
        id: d.id, name: d.name, short: d.short, color: d.color, markets: d.markets, costs: d.costs, liveRoute: d.liveRoute, instrument: d.instrument, minPositionZar: d.minPositionZar, sizeStepZar: d.sizeStepZar, equityZar: r.equityZar, sizing: r.sizing,
        switch: effective(s.killSwitches, 'desk', d.id), level: s.risk.levels[d.id],
        meta: r.meta, leaderboard: r.leaderboard.map(slim),
        candidates: r.candidates.slice(0, 40).map(slim), candidateCount: r.candidates.length, passedCount: r.candidates.filter((c) => c.passed).length,
        paper: { ...r.paper, exitDates: undefined, curve: r.paper.curve.filter((_, i, arr) => i % Math.ceil(arr.length / 300) === 0 || i === arr.length - 1) },
        projections: r.projections,
        live: s.desksLive?.[d.id] || null,
        log: r.log.slice(-40),
      };
    }),
  });
}

const pick = (m) => m && ({ trades: m.trades, winRate: m.winRate, avgRet: m.avgRet, profitFactor: m.profitFactor, maxDD: m.maxDD, totalRet: m.totalRet, sharpe: m.sharpe, tstat: m.tstat });

const MODEL_TIER = (m = '') => (m.includes('opus') ? 'top' : m.includes('sonnet') ? 'mid' : 'cheap');
function usageOf(s, a) {
  const u = s.usage?.[a.id] || { tasks: 0, toolCalls: 0, denied: 0, blocked: 0, spendUsd: 0, tokens: 0, sentBack: 0, passed: 0 };
  return { ...u, spendUsd: +(u.spendUsd || 0).toFixed(2), tier: MODEL_TIER(a.model), doneToday: s.agents[a.id]?.doneToday?.length || 0 };
}
/** XP and level: the quant pod's comes from its real research record; everyone else's from finished work and compliance results. */
function growthOf(world, a, s) {
  const pod = world.lab?.().memory?.agents?.[a.id];
  if (pod) return { kind: 'research', xp: pod.xp, level: pod.level, built: pod.built, survived: pod.survived, onBoard: pod.board, died: pod.died, killed: pod.killed, bestFitness: pod.bestFitness, lessons: pod.lessons, learns: true };
  const u = s.usage?.[a.id] || {};
  const xp = Math.max(0, (u.tasks || 0) * 2 + (u.passed || 0) * 3 - (u.sentBack || 0) * 4 - (u.denied || 0));
  return { kind: 'work', xp, level: 1 + Math.floor(Math.sqrt(xp / 12)), passRate: u.passed + u.sentBack ? Math.round((u.passed / (u.passed + u.sentBack)) * 100) : null, learns: false };
}
const buildingOfAgent = (a) => (a.dept === 'command' ? 'town-hall' : a.dept === 'business' ? a.business : a.dept);

/** Town Hall boards: next steps (with progress) and agent management. */
export function boardsView(world) {
  const s = world.store.get();
  const agents = world.agents.map((a) => {
    const st = s.agents[a.id] || {};
    return { ...slimAgent(a, st, !!s.disabled?.[a.id]), building: buildingOfAgent(a), suspended: !!s.suspended[a.id], usage: usageOf(s, a), growth: growthOf(world, a, s) };
  });
  const totals = agents.reduce((t, a) => ({ tasks: t.tasks + a.usage.tasks, toolCalls: t.toolCalls + a.usage.toolCalls, tokens: t.tokens + a.usage.tokens, spendUsd: t.spendUsd + a.usage.spendUsd, denied: t.denied + a.usage.denied }), { tasks: 0, toolCalls: 0, tokens: 0, spendUsd: 0, denied: 0 });
  return redact({ roadmap: roadmap(world), brains: world.brains?.status() ?? null, agents, totals: { ...totals, spendUsd: +totals.spendUsd.toFixed(2), count: agents.length, on: agents.filter((a) => !a.off).length, working: agents.filter((a) => a.working).length, suspended: agents.filter((a) => a.suspended).length }, currency: world.config.currency, mode: world.config.mode });
}

/** Evolution lab: what the pod is testing now, what has been tested, what died and why, and who built each one. */
export function labView(world, q = {}) {
  const lab = world.lab();
  const all = lab.genomes;
  let list = all;
  if (q.status) list = list.filter((g) => g.status === q.status);
  if (q.agent) list = list.filter((g) => g.builtBy === q.agent || g.killedBy === q.agent);
  if (q.symbol) list = list.filter((g) => g.symbol === q.symbol);
  if (q.strategy) list = list.filter((g) => g.strategy === q.strategy);
  const sort = q.sort || 'best';
  list = [...list].sort((a, b) => (sort === 'new' ? (b.round - a.round) || (b.generation - a.generation) : ((b.oos?.rPerYear ?? -999) - (a.oos?.rPerYear ?? -999)) || ((b.fitness ?? -99) - (a.fitness ?? -99))));
  const page = Math.max(0, Number(q.page) || 0), per = 40;
  const counts = {};
  for (const g of all) counts[g.status] = (counts[g.status] || 0) + 1;
  const desk = world.desks()[world.config.trading.desks.find((d) => d.kind === 'scalp').id];
  const pod = Object.values(POD).map((p) => ({ ...p, ...(lab.memory.agents[p.id] || {}), paramStats: lab.memory.paramStats[p.id] || null }));
  return redact({
    live: lab.live, round: lab.memory.round, history: lab.memory.history, gates: GATES5, splits: SPLITS,
    liveBoard: desk?.leaderboard || [], counts, total: all.length, filtered: list.length, page, pages: Math.ceil(list.length / per),
    genomes: list.slice(page * per, page * per + per),
    graveyard: lab.memory.graveyard.slice(0, 30), hallOfFame: lab.memory.hallOfFame.slice(0, 20), pod,
    families: Object.entries(lab.memory.families).map(([k, f]) => ({ key: k, strategy: k.split(':')[0], symbol: k.split(':')[1], ...f })).sort((a, b) => (b.survivors - a.survivors) || ((b.bestOosR ?? -99) - (a.bestOosR ?? -99))),
  });
}
