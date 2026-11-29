// End-of-day reports. Department managers report to the Mayor (only departments that did work);
// the Head of R&D sends the daily R&D report; the Mayor writes Shaun's daily brief.

import { uid } from '../core/store.js';
import { DEPARTMENTS } from '../business/org.js';
import { goLiveChecklist } from '../trading/golive.js';

let RATE = 18;
const zar = (x) => `${x < 0 ? '-' : ''}R${Math.abs(x * RATE).toFixed(0)}`; // ledger is USD (APIs bill in USD); shown in rand
const rand = (x) => `${x < 0 ? '-' : ''}R${Math.abs(x).toFixed(2)}`;
const deptName = (id) => (id === 'wall-street' ? 'Wall Street quant pod' : id === 'command' ? 'Town Hall' : DEPARTMENTS.find((d) => d.id === id)?.name || id);

export function moneyForDay(s, config, day) {
  const out = {};
  for (const b of config.businesses.filter((x) => !x.empty)) out[b.id] = { name: b.name, revenue: 0, cost: 0 };
  out['wall-street'] = { name: 'Wall Street', revenue: 0, cost: 0 };
  out.shared = { name: 'Shared', revenue: 0, cost: 0 };
  for (const l of s.ledger) {
    if (day != null && l.simDay !== day) continue;
    const k = out[l.business] ? l.business : config.trading.desks.some((d) => d.id === l.business) ? 'wall-street' : 'shared';
    out[k][l.kind === 'revenue' ? 'revenue' : 'cost'] += l.amountUsd;
  }
  for (const v of Object.values(out)) { v.revenue = +v.revenue.toFixed(2); v.cost = +v.cost.toFixed(2); v.net = +(v.revenue - v.cost).toFixed(2); }
  return out;
}

export function buildDeptReport({ s, config, agents, key, items, day, security }) {
  const [dept, sub] = key.split(':');
  const biz = dept === 'business' ? sub : null, desk = dept === 'business' ? null : sub;
  const mgr = biz ? agents.find((a) => a.id === `gm-${biz}`) : agents.find((a) => a.manager && a.dept === dept && (desk ? a.desk === desk : dept !== 'wall-street' || !a.desk));
  const title = biz ? `${config?.businesses.find((b) => b.id === biz)?.name || biz} HQ: end of day` : desk ? `${mgr?.role || 'Desk'}: end of day` : `${deptName(dept)}: end of day`;
  const lines = [];
  for (const { agent, items: done } of items) for (const d of done) lines.push({ agent, task: d.title, business: d.business || d.desk, result: d.result, status: d.status });
  let summary;
  if (security) {
    const high = security.filter((x) => x.severity === 'high').length;
    summary = security.length ? `${security.length} security event(s) today, ${high} high. Posture ${s.cyber?.posture || 'green'}.` : `Quiet day. No incidents. Posture ${s.cyber?.posture || 'green'}. Gateway, vault, secret and injection checks all ran.`;
    for (const x of security) lines.push({ agent: x.agent, task: x.title, result: x.severity });
  } else {
    const waiting = lines.filter((l) => l.status === 'awaiting_approval').length;
    summary = `${lines.length} task(s) done${waiting ? `, ${waiting} waiting for Shaun's approval` : ''}.`;
    if (desk && s.desksLive?.[desk]) { const l = s.desksLive[desk]; summary += ` Paper P&L today ${l.dayPct >= 0 ? '+' : ''}${l.dayPct.toFixed(2)}% (${rand(l.dayZar || 0)}), equity ${rand(l.equity)}.`; }
  }
  return { id: uid('rep'), type: security ? 'security' : 'department', day, at: s.clock.label, dept, desk, business: biz, from: mgr?.name, fromRole: mgr?.role, to: 'Mayor Jarvis', title, summary, lines };
}

export function buildRndReport({ s, agents, day }) {
  const head = agents.find((a) => a.id === 'mgr-rnd');
  const ideas = s.brain.notes.filter((nn) => nn.kind === 'rnd' && nn.at?.startsWith(`Day ${day} `));
  return {
    id: uid('rep'), type: 'rnd', day, at: s.clock.label, dept: 'rnd', from: head.name, fromRole: head.role, to: 'Mayor Jarvis',
    title: 'R&D: daily improvements report',
    summary: ideas.length ? `${ideas.length} improvement idea(s) from social media, YouTube and the web. Each one is filed in The Brain for its department to try.` : 'No R&D scans finished today.',
    lines: ideas.map((i) => ({ agent: i.by, task: `For ${deptName(i.dept)}`, result: i.text })),
  };
}

/** Sunday: the Head of Wall Street's weekly review with the go-live checklist. */
export function buildWeeklyTradingReview({ s, config, day, desks }) {
  const gl = goLiveChecklist(config, s, desks);
  const acc = config.trading.account;
  const eq = config.trading.desks.filter((d) => !d.parked).reduce((a, d) => a + (s.desksLive?.[d.id]?.equity ?? (acc.startingEquity * (acc.allocation?.[d.id] ?? 0.5))), 0);
  return {
    id: uid('rep'), type: 'weekly', day, at: s.clock.label, dept: 'wall-street', from: 'Gordon', fromRole: 'Head of Wall Street', to: 'Mayor Jarvis',
    title: `Wall Street weekly review: week ending Day ${day}`,
    summary: `Paper account R${eq.toFixed(2)} of R${acc.startingEquity} start (${(((eq / acc.startingEquity) - 1) * 100).toFixed(2)}%). Go-live gates: ${gl.map((g) => `${g.short} ${g.passed}/${g.total}`).join(', ')}. No real money until every gate passes and you approve.`,
    lines: gl.flatMap((g) => g.items.map((i) => ({ agent: g.short, task: i.label, result: `${i.ok ? 'PASS' : 'not yet'}: ${i.detail}` }))),
  };
}

export function buildMayorBrief({ s, config, day, desks }) {
  RATE = config.currency?.usdzar || RATE;
  const money = moneyForDay(s, config, day);
  const mtd = moneyForDay(s, config, null);
  const urgent = [];
  const pending = s.approvals.filter((a) => a.status === 'pending');
  if (pending.length) urgent.push(`${pending.length} approval(s) waiting for you`);
  for (const i of s.incidents.filter((x) => x.status === 'open' && x.severity === 'high')) urgent.push(`Security: ${i.title}`);
  for (const [id, v] of Object.entries(s.killSwitches.businesses)) if (v !== 'run') urgent.push(`${id} is ${v}`);
  for (const [id, v] of Object.entries(s.killSwitches.desks)) if (v !== 'run') urgent.push(`${id} desk is ${v}`);
  if (s.killSwitches.global !== 'run') urgent.push(`GLOBAL switch is ${s.killSwitches.global}`);
  const susp = Object.keys(s.suspended || {});
  if (susp.length) urgent.push(`${susp.length} agent(s) suspended by Cybersecurity: ${susp.join(', ')}`);
  const stale = pending.filter((a) => a.simDay != null && day - a.simDay >= 1).length;
  if (stale) urgent.push(`${stale} approval(s) are a day old and will expire after ${config.approvals.expireAfterSimDays ?? 2} days`);
  const month = new Date().toISOString().slice(0, 7);
  const sp = s.spend[month] || { total: 0, byBusiness: {} };
  if (sp.total > config.budget.monthlyTotalUsd * 0.8) urgent.push(`Spend is at ${Math.round((sp.total / config.budget.monthlyTotalUsd) * 100)}% of the monthly budget`);

  const trading = config.trading.desks.map((d) => {
    const l = s.desksLive?.[d.id];
    const lb = desks?.[d.id]?.leaderboard || [];
    return { parked: !!d.parked, desk: d.short, level: s.risk.levels[d.id], dayPct: l ? +l.dayPct.toFixed(2) : 0, dayZar: l?.dayZar ? +l.dayZar.toFixed(2) : 0, equityZar: l ? +l.equity.toFixed(2) : desks?.[d.id]?.equityZar ?? null, drawdownPct: l ? +l.drawdownPct.toFixed(2) : 0, live: lb.filter((c) => c.promotable).length };
  });
  const doneToday = s.workOrders.filter((w) => w.createdDay === day || w.history.some((h) => h.at?.startsWith(`Day ${day} `)));
  const progress = Object.fromEntries(config.businesses.filter((b) => !b.empty).map((b) => [b.id, { name: b.name, done: doneToday.filter((w) => w.business === b.id && (w.status === 'done' || w.status === 'awaiting_approval')).length, open: s.workOrders.filter((w) => w.business === b.id && ['queued', 'in_progress', 'review'].includes(w.status)).length }]));
  const reportsToday = s.reports.filter((r) => r.day === day && r.type !== 'mayor').map((r) => ({ id: r.id, title: r.title, from: r.from, summary: r.summary }));
  const totalRev = Object.values(money).reduce((a, b) => a + b.revenue, 0), totalCost = Object.values(money).reduce((a, b) => a + b.cost, 0);
  const notes = s.brain.notes.filter((x) => x.kind === 'rnd');
  const experiments = { testing: notes.filter((x) => x.status === 'testing').length, adoptedToday: s.brain.notes.filter((x) => x.kind === 'experiment' && x.at?.startsWith(`Day ${day} `) && x.text.includes('Kept')).length, droppedToday: s.brain.notes.filter((x) => x.kind === 'experiment' && x.at?.startsWith(`Day ${day} `) && x.text.includes('Dropped')).length, waiting: notes.filter((x) => (x.status || 'new') === 'new').length };
  const projects = { open: (s.projects || []).filter((p) => p.status === 'open').length, shippedToday: (s.projects || []).filter((p) => p.status === 'shipped' && p.closedDay === day).length };
  const paperTotal = trading.filter((t) => !t.parked).reduce((a, t) => a + (t.equityZar || 0), 0);
  return {
    id: uid('rep'), type: 'mayor', day, at: s.clock.label, from: 'Mayor Jarvis', fromRole: 'Mayor', to: 'Shaun',
    title: `Mayor's daily brief: Day ${day}`,
    summary: `${urgent.length ? `${urgent.length} urgent item(s). ` : 'Nothing urgent. '}Businesses ${zar(totalRev)} in, ${zar(totalCost)} out today (mock). Paper account R${paperTotal.toFixed(2)} of R${config.trading.account?.startingEquity ?? ''} (${trading.map((t) => `${t.desk} ${t.dayPct >= 0 ? '+' : ''}${t.dayPct}%`).join(', ')}). ${projects.shippedToday} project(s) shipped, ${experiments.adoptedToday} experiment(s) kept.`,
    urgent, money, monthToDate: mtd, usdzar: RATE, spend: { monthTotal: +sp.total.toFixed(2), cap: config.budget.monthlyTotalUsd, byBusiness: sp.byBusiness }, trading, progress, experiments, projects, goLive: goLiveChecklist(config, s, desks).map((g) => ({ desk: g.short, passed: g.passed, total: g.total })), reports: reportsToday,
    mock: config.mode === 'mock',
  };
}
