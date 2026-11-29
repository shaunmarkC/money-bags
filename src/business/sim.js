// The town's day cycle (mock mode). One tick = 10 sim minutes during the day, 1 hour at night.
//   08:00  expired approvals are cleared; GMs open projects (research -> scripts -> creative -> outward)
//          and turn yesterday's best R&D idea into an experiment; finance reconciles; R&D scans
//          (daily for money-making departments, Mondays for the rest); the quant pod and desks get jobs
//   11:00, 14:00  more batches, so the day has a rhythm
//   day    managers assign work to free agents; agents work at their PCs, calling tools through the
//          gateway; managers review (proof checklist); outward work becomes a real Compliance work order
//          (it can fail and send work back); only then does it reach Shaun's approval queue
//          free agents leave their desks: breakroom, coffee, chatting with another free agent
//   16:00  each trading desk plays one paper-trading day (the next hold-out bar)
//   18:00  every department that did something sends its manager's report to the Mayor
//   18:30  Head of R&D sends the R&D report; the Mayor writes Shaun's daily brief
//   night  agents go home; the cyber night shift, the nightly re-rank and the state backup keep running
//   Sunday the Head of Wall Street sends a weekly review with the go-live checklist

import { pickTask, rndTask, pick, n, PIPELINES, taskByKey, TASKS, experimentTask } from './tasks.js';
import { TOOLS } from '../security/gateway.js';
import { effective } from '../command/killswitch.js';
import { uid } from '../core/store.js';
import { rngFrom } from '../trading/evolution.js';
import { buildMayorBrief, buildDeptReport, buildRndReport, buildWeeklyTradingReview } from '../command/reports.js';

const IDLE_SPOTS = [['breakroom', 'Chilling on the breakroom couch'], ['coffee', 'Making a coffee'], ['coffee', 'At the coffee machine'], ['breakroom', 'Playing ping pong'], ['water', 'At the water cooler'], ['window', 'Looking out the window']];
const CHATS = ['the weekend', 'last night’s match', 'the new coffee beans', 'which AI model is best', 'the Mayor’s new hat', 'a meme from R&D', 'lunch plans'];
const WORK_START = 8 * 60, WORK_END = 18 * 60;

export const fmtClock = (c) => `Day ${c.day} · ${String(Math.floor(c.minute / 60)).padStart(2, '0')}:${String(c.minute % 60).padStart(2, '0')}`;

export const buildingOf = (a) => (a.dept === 'business' ? a.business : a.dept === 'command' ? 'town-hall' : a.dept);
const isMonday = (day) => day % 7 === 1;
const isSunday = (day) => day % 7 === 0;

export function createSim({ config, store, gateway, cyber, brains = null, agents, desks, backup = () => {}, labInfo = null }) {
  const rng = rngFrom((store.get().clock?.tick || 0) + 1234);
  const byId = new Map(agents.map((a) => [a.id, a]));
  const workers = agents.filter((a) => !a.manager);
  const managerOf = (dept, desk, business) => (dept === 'business' ? byId.get(`gm-${business}`) : agents.find((a) => a.manager && a.dept === dept && (desk ? a.desk === desk : !a.desk || dept !== 'wall-street')));
  const businesses = config.businesses.filter((b) => !b.empty);
  let busy = false;

  const A = (s, id) => (s.agents[id] ||= { status: 'home', location: 'home', activity: 'Off duty', screen: [], doneToday: [] });
  const screen = (s, id, line) => { const a = A(s, id); a.screen.push({ at: s.clock.label, line }); if (a.screen.length > 40) a.screen.shift(); };

  // ---------- file work orders ----------
  // GMs run projects: each stage is filed when the one before it is done, so research feeds scripts,
  // scripts feed creative, and only finished work goes outward. Up to 2 open projects per business.
  // Recurring work (analytics, finance, business staff, newsletters, sales) is filed on its own cadence.
  // Outward work is throttled: one open item per business per department, so the approval queue stays short.
  const OPEN = ['queued', 'in_progress', 'review', 'compliance', 'awaiting_approval'];
  const wo = (s, o) => { const w = { id: uid('wo'), createdDay: s.clock.day, status: 'queued', history: [{ at: s.clock.label, what: `Filed by ${o.filedBy}` }], ...o }; s.workOrders.push(w); return w; };
  const fromTask = (t, b, extra = {}) => ({ business: b.id, title: t.title(rng, b.id), hours: t.hours, steps: t.steps, tools: t.tools, outward: t.outward, amountUsd: t.amountUsd, resultText: t.result(rng, b.id), filedBy: `${b.name} GM`, ...extra });
  const outwardOpen = (s, biz, dept) => s.workOrders.some((w) => w.business === biz && w.dept === dept && w.outward && OPEN.includes(w.status));

  function fileStage(s, b, project) {
    const [dept, key] = project.stages[project.stage];
    const t = taskByKey(dept, key, b.id);
    if (!t) return;
    const prefer = dept === 'business' && t.role ? `${b.id}-${t.role}` : undefined;
    const w = wo(s, fromTask(t, b, { dept, projectId: project.id, preferAgent: prefer, title: `${project.name} · ${t.title(rng, b.id)}` }));
    project.current = w.id;
  }

  function fileWork(s, batch = 'morning') {
    const day = s.clock.day;
    s.projects ||= [];
    for (const b of businesses) {
      if (effective(s.killSwitches, 'business', b.id) !== 'run') continue;
      // projects
      const open = s.projects.filter((p) => p.business === b.id && p.status === 'open');
      if (open.length < 2 && batch === 'morning') {
        const tpl = pick(rng, PIPELINES[b.id] || []);
        if (tpl) {
          const project = { id: uid('prj'), business: b.id, name: tpl.name, stages: tpl.stages, stage: 0, status: 'open', openedDay: day };
          s.projects.push(project);
          fileStage(s, b, project);
        }
      }
      if (batch !== 'morning') continue;
      // daily numbers
      const at = taskByKey('analytics', 'numbers');
      wo(s, fromTask(at, b, { dept: 'analytics' }));
      // business HQ staff
      for (const t of TASKS.business[b.id] || []) {
        if (t.weekly && !isMonday(day)) continue;
        if (t.outward && outwardOpen(s, b.id, 'business')) continue;
        wo(s, fromTask(t, b, { dept: 'business', preferAgent: `${b.id}-${t.role}` }));
      }
      // weekly newsletter (Mondays) and daily prospecting for the agency
      if (isMonday(day) && b.departments.includes('email') && !outwardOpen(s, b.id, 'email')) wo(s, fromTask(taskByKey('email', 'newsletter'), b, { dept: 'email' }));
      if (b.departments.includes('sales') && day % 2 === 1 && !outwardOpen(s, b.id, 'sales')) wo(s, fromTask(taskByKey('sales', 'prospect'), b, { dept: 'sales' }));
      // one experiment a day from the best untested R&D idea for this business's departments
      const idea = s.brain.notes.filter((x) => x.kind === 'rnd' && (x.status || 'new') === 'new' && b.departments.includes(x.dept)).sort((x, y) => (y.ice || 0) - (x.ice || 0))[0];
      if (idea) {
        const t = experimentTask(rng, idea);
        Object.assign(idea, { status: 'testing', business: b.id });
        wo(s, { business: b.id, dept: idea.dept, title: t.title, hours: t.hours, steps: t.steps, tools: t.tools, resultText: t.result(rng), experimentOf: idea.id, filedBy: `${b.name} GM` });
      }
    }
    if (batch === 'morning') {
      // Town Hall staff
      for (const t of TASKS.command) if (!t.weekly || isMonday(day)) wo(s, { business: null, dept: 'command', preferAgent: `command-${t.role}`, title: t.title(), hours: t.hours, steps: t.steps, tools: t.tools, resultText: t.result(rng), filedBy: 'Mayor Jarvis' });
      // finance
      for (const t of TASKS.finance) if (!t.weekly || isMonday(day)) wo(s, { business: null, dept: 'finance', title: t.title(), hours: t.hours, steps: t.steps, tools: t.tools, resultText: t.result(rng), filedBy: 'Midas (CFO)' });
      // engineering: one build a week
      if (isMonday(day)) { const t = taskByKey('dev', 'landing'); wo(s, { business: pick(rng, businesses).id, dept: 'dev', title: t.title(), hours: t.hours, steps: t.steps, tools: t.tools, resultText: t.result(rng), filedBy: 'Bolt (Engineering)' }); }
      // R&D: daily for money-making departments and both desks, Mondays for support departments
      for (const r of workers.filter((a) => a.dept === 'rnd')) {
        if (r.cadence === 'weekly' && !isMonday(day)) continue;
        if (r.cadence === 'weekly-sunday' && (!isSunday(day) || s.workOrders.some((w) => w.dept === 'rnd' && w.status === 'queued'))) continue;
        const t = rndTask(rng, r.serves);
        wo(s, { business: null, dept: 'rnd', serves: r.serves, preferAgent: r.id, title: t.title, hours: t.hours, steps: t.steps, tools: t.tools, resultText: t.result(), ice: t.ice, rnd: true, filedBy: 'Head of R&D' });
      }
    }
    if (batch === 'afternoon') return;
    // Wall Street: the shared quant pod researches for both desks; each desk sizes, risks and executes
    const runningDesks = config.trading.desks.filter((d) => effective(s.killSwitches, 'desk', d.id) === 'run');
    if (!runningDesks.length) return;
    // the Forex & Gold desk is the focus: it gets the pod every batch; parked desks only on Sundays when nothing else is queued
    const focus = runningDesks.filter((d) => !d.parked);
    const desk = (isSunday(day) && batch === 'late' ? runningDesks.find((d) => d.parked) : null) || focus[0] || runningDesks[0];
    const sym = () => pick(rng, desk.markets);
    const lab = labInfo?.() || {};
    const live = lab.live || {};
    const fxRes = desks()?.[desk.id];
    const lastLog = (role) => (fxRes?.log || []).filter((l) => l.role === role).at(-1)?.msg;
    const podJobs = desk.parked ? [
      ['ws-scout', `Low-priority check on the parked ${desk.short} desk`, ['backtest.run'], 'Re-ran the daily equities lab on paper; nothing changes until Shaun un-parks the desk'],
    ] : batch === 'late' ? [
      ['ws-designer', `Seed new 5m rule cards for ${desk.short} from today's R&D`, ['brain.read', 'brain.write'], lastLog('Designer') || 'Seeded the next round from the best genomes so far'],
      ['ws-tuner', `Work the stop loss and take profit on ${sym()}`, ['backtest.run'], (lab.memory?.agents?.['ws-tuner']?.lessons || [])[0] || 'Tuned TP/SL and break-even on the survivors'],
    ] : [
      ['ws-scout', `Research round ${live.running ? live.round : (lab.memory?.round || 0) + 1}: short-term forex and gold ideas`, ['brain.read', 'brain.write'], (lab.memory?.agents?.['ws-scout']?.lessons || [])[0] || 'Read the R&D notes, queued ideas for the next round'],
      ['ws-mutator', `Evolve 5m variants on ${sym()}`, ['backtest.run'], live.snap ? `${live.snap.tested} variants tested so far this round` : (lastLog('Mutator') || 'Variants evolved')],
      ['ws-verifier', 'Run the 5 validation gates on the finalists', ['backtest.run'], lastLog('Verifier') || 'Gates run on out-of-sample data'],
      ['ws-quant', 'Hold-out check and live board', ['backtest.run'], lastLog('Quant') || 'Board checked'],
    ];
    for (const [agent, title, tools, result] of podJobs) wo(s, { business: null, dept: 'wall-street', preferAgent: agent, title, hours: n(rng, 1, 3), steps: ['Loading data', 'Running', 'Checking results', 'Writing up'], tools, resultText: result, filedBy: 'Gordon (Head of Wall Street)' });
    if (batch !== 'morning') return;
    for (const d of runningDesks.filter((x) => !x.parked || isSunday(day))) {
      const lv = s.risk.levels[d.id];
      const sz = desks()?.[d.id]?.sizing?.find((x) => x.level === lv);
      const jobs = [
        ['risk-manager', d.kind === 'scalp' ? `Size today's trades at ${sz?.riskPct ?? '?'}% risk per trade` : `Size positions in rand at risk level ${lv}`, ['backtest.run'], d.kind === 'scalp' ? (sz ? `Risk R${sz.targetZar} per trade; ${sz.per.filter((x) => !x.none).map((x) => `${x.symbol} ${x.tradable ? `${x.lots} lots` : 'too small for 0.01 lots'}`).join(', ') || 'no live strategy, desk flat'}. Daily stop -${d.limits.dailyLossLimitPct}%, kill at -${d.limits.maxDrawdownKillPct}%` : 'Sizing checked') : sz ? (sz.tradable ? `R${sz.positionZar} per position (target R${sz.targetZar}); within the broker minimum` : `Target R${sz.targetZar} is below the broker minimum (R${d.minPositionZar}); desk stays flat at this level`) : 'Sizing checked'],
        ['execution-trader', d.kind === 'scalp' ? 'Place 5m paper orders with hard stop loss and take profit' : 'Paper orders for today, rounded to broker size steps', ['broker.paper_order'], d.kind === 'scalp' ? 'Every paper order went in with its SL and TP attached; break-even and trailing moves logged' : 'Paper orders placed at the model sizes; fills logged against the backtest'],
        ['portfolio-manager', 'Correlation check on the leaderboard', ['backtest.run'], 'No live strategy is too similar to another'],
      ];
      for (const [role, title, tools, result] of jobs) wo(s, { business: null, desk: d.id, dept: 'wall-street', preferAgent: `${d.id}-${role}`, title, hours: n(rng, 1, 2), steps: ['Loading positions', 'Running', 'Checking results', 'Writing up'], tools, resultText: result, filedBy: byId.get(`head-${d.id}`).name });
    }
  }

  // ---------- assignment ----------
  function assign(s) {
    for (const wo of s.workOrders.filter((w) => w.status === 'queued')) {
      if (wo.business && effective(s.killSwitches, 'business', wo.business) === 'stopped') { wo.status = 'cancelled'; wo.history.push({ at: s.clock.label, what: 'Cancelled: business stopped' }); continue; }
      if (wo.business && effective(s.killSwitches, 'business', wo.business) !== 'run') continue;
      if (wo.desk && effective(s.killSwitches, 'desk', wo.desk) !== 'run') continue;
      const pool = workers.filter((a) => a.dept === wo.dept && (!wo.desk || a.desk === wo.desk) && (wo.dept !== 'business' || a.business === wo.business) && !s.suspended[a.id] && !s.disabled?.[a.id] && A(s, a.id).status !== 'working');
      const agent = pool.find((a) => a.id === wo.preferAgent) || (wo.preferAgent ? null : pick(rng, pool));
      if (!agent) continue;
      const mgr = managerOf(wo.dept, wo.desk, wo.business);
      // only plan tool calls the assignee is allowed to make (the gateway would deny the rest anyway)
      const allowed = wo.tools.filter((t) => agent.tools.includes(t));
      wo.tools = allowed.length ? allowed : agent.tools.filter((t) => !TOOLS[t]?.outward && !TOOLS[t]?.approval).slice(0, 1);
      Object.assign(wo, { status: 'in_progress', assignee: agent.id, manager: mgr?.id, startedTick: s.clock.tick, ticksNeeded: Math.max(2, Math.round((wo.hours * 60) / 10)), progress: 0, stepIdx: -1 });
      wo.history.push({ at: s.clock.label, what: `${mgr?.name || 'Manager'} assigned it to ${agent.name}` });
      if (mgr) screen(s, mgr.id, `Assigned "${wo.title}" to ${agent.name}`);
      const a = A(s, agent.id);
      Object.assign(a, { status: 'working', location: 'desk', activity: wo.title, woId: wo.id, chatWith: null });
      screen(s, agent.id, `New task from ${mgr?.name}: ${wo.title}`);
    }
  }

  // ---------- working ----------
  async function work(s) {
    for (const wo of s.workOrders.filter((w) => w.status === 'in_progress')) {
      const blocked = (wo.business && effective(s.killSwitches, 'business', wo.business) !== 'run') || (wo.desk && effective(s.killSwitches, 'desk', wo.desk) !== 'run') || s.killSwitches.global !== 'run';
      if (blocked) { A(s, wo.assignee).activity = `Paused: ${wo.title}`; continue; }
      wo.progress++;
      const step = Math.min(wo.steps.length - 1, Math.floor((wo.progress / wo.ticksNeeded) * wo.steps.length));
      if (step !== wo.stepIdx) {
        wo.stepIdx = step;
        screen(s, wo.assignee, wo.steps[step]);
        const tool = wo.tools[step % wo.tools.length];
        if (tool) {
          const r = await gateway.callTool({ agent: wo.assignee, tool, business: wo.business, desk: wo.desk, args: { task: wo.title } });
          screen(s, wo.assignee, `→ ${tool}: ${r.status}${r.reason ? ` (${r.reason})` : ''}${r.result?.mock ? ' [mock]' : ''}`);
          if (tool === 'web.read' && r.result?.text && cyber.scoreContent({ agent: wo.assignee, source: r.result.url, text: r.result.text })) {
            wo.tainted = true;
            screen(s, wo.assignee, '⚠ Page contained hidden instructions. Injection Watch tainted it; ignoring them.');
          }
        }
      }
      if (wo.progress >= wo.ticksNeeded && wo.rnd && !wo.live && brains?.wants('rnd')) startResearch(s, wo);
      if (wo.live === 'thinking') { A(s, wo.assignee).activity = `Researching for real (Claude + web search): ${wo.title}`; continue; }
      if (wo.progress >= wo.ticksNeeded) {
        wo.status = 'review';
        wo.history.push({ at: s.clock.label, what: `${byId.get(wo.assignee).name} finished; sent to ${byId.get(wo.manager)?.name} for review` });
        s.outputs.push({ id: uid('out'), agent: wo.assignee, wo: wo.id, text: wo.resultText });
        screen(s, wo.assignee, `Done. Sent to ${byId.get(wo.manager)?.name} for review.`);
        Object.assign(A(s, wo.assignee), { status: 'idle', woId: null });
      }
    }
  }

  // ---------- real thinking (Claude API), step 1 of going live ----------
  // The call runs in the background; the work order waits until the answer is back, then goes to review as usual.
  function startResearch(s, wo) {
    wo.live = 'thinking';
    screen(s, wo.assignee, 'Researching for real: Claude with web search…');
    const done = (fn) => store.update((st) => { const w = st.workOrders.find((x) => x.id === wo.id); if (w) fn(st, w); });
    brains.research(wo).then((r) => done((st, w) => {
      if (r.ok) {
        w.live = 'done';
        w.resultText = `${r.text.replace(/\s*\n+\s*/g, ' · ')} (live: ${r.model}, $${r.costUsd.toFixed(3)})`;
        w.sources = r.sources;
        if (r.tainted) w.tainted = true;
        screen(st, w.assignee, `Real finding written ($${r.costUsd.toFixed(3)}).${r.tainted ? ' ⚠ Injection Watch tainted it.' : ''}`);
      } else {
        w.live = 'failed';
        w.resultText = `${w.resultText} (live call skipped: ${r.reason})`;
        screen(st, w.assignee, `Live call didn't work (${r.reason}); filed the mock finding instead.`);
      }
    })).catch((e) => done((st, w) => { w.live = 'failed'; screen(st, w.assignee, `Live call failed: ${String(e?.message || e).slice(0, 120)}`); }));
  }

  // ---------- manager review, compliance, approval ----------
  const COMPLIANCE_FAILS = ['affiliate disclosure is missing or below the fold', 'a health claim needs a source', 'a brand name in the title may be trademarked', 'the ad makes a before/after promise the platform bans', 'an image looks too close to a known character'];
  async function review(s) {
    for (const wo of s.workOrders.filter((w) => w.status === 'review')) {
      const mgr = byId.get(wo.manager);
      const pass = rng() < 0.85 || wo.reworked;
      if (!pass) {
        const why = pick(rng, ['the hook buries the result', 'no proof attached', 'claims need a source', 'brand voice is off', 'missing the call to action']);
        wo.reworked = true;
        Object.assign(wo, { status: 'queued', preferAgent: wo.assignee, hours: wo.hours / 2 });
        wo.history.push({ at: s.clock.label, what: `${mgr.name} sent it back: ${why}` });
        screen(s, mgr.id, `Sent back "${wo.title}": ${why}`);
        s.brain.notes.push({ id: uid('note'), kind: 'lesson', dept: wo.dept, at: s.clock.label, by: mgr.name, text: `Lesson for ${wo.dept}: ${why}. Check this before sending work for review.` });
        continue;
      }
      wo.history.push({ at: s.clock.label, what: `${mgr.name} approved it (proof checklist passed)` });
      screen(s, mgr.id, `Reviewed "${wo.title}" from ${byId.get(wo.assignee).name}: proof checklist passed`);
      if (wo.rnd) s.brain.notes.push({ id: uid('note'), kind: 'rnd', dept: wo.serves, at: s.clock.label, by: byId.get(wo.assignee).name, text: wo.resultText, ice: wo.ice, status: wo.serves === 'wall-street' ? 'testing' : 'new', live: wo.live === 'done', sources: wo.sources, tainted: wo.tainted || undefined });
      if (wo.experimentOf) {
        const idea = s.brain.notes.find((x) => x.id === wo.experimentOf);
        if (idea) { idea.status = wo.resultText.startsWith('Kept') ? 'adopted' : 'dropped'; idea.result = wo.resultText; }
        s.brain.notes.push({ id: uid('note'), kind: 'experiment', dept: wo.dept, at: s.clock.label, by: 'Experiment Analyst', text: `${wo.title}: ${wo.resultText}` });
      }
      if (wo.complianceFor) { await complianceDone(s, wo); wo.status = 'done'; }
      else if (wo.outward) {
        // outward work goes to Compliance as its own work order before it can reach Shaun
        wo.status = 'compliance';
        const t = TASKS.compliance[0];
        const cw = { id: uid('wo'), createdDay: s.clock.day, status: 'queued', business: wo.business, dept: 'compliance', title: t.title(rng, wo.business, wo.title.split(' · ').pop()), hours: t.hours, steps: t.steps, tools: t.tools, resultText: t.result(), complianceFor: wo.id, filedBy: mgr.name, history: [{ at: s.clock.label, what: `Sent to Compliance by ${mgr.name}` }] };
        s.workOrders.push(cw);
        wo.history.push({ at: s.clock.label, what: 'Sent to Compliance' });
      } else wo.status = 'done';
      if (wo.status === 'done' || wo.status === 'compliance') {
        const u = ((s.usage ||= {})[wo.assignee] ||= { tasks: 0, toolCalls: 0, denied: 0, blocked: 0, spendUsd: 0, tokens: 0, sentBack: 0, passed: 0 });
        const ag = byId.get(wo.assignee);
        u.tasks++; u.tokens += Math.round(wo.hours * (ag?.manager ? 12000 : 8000)); u.lastDone = s.clock.label;
        A(s, wo.assignee).doneToday.push({ wo: wo.id, title: wo.title, business: wo.business, desk: wo.desk, result: wo.resultText, status: wo.status === 'compliance' ? 'with_compliance' : wo.status });
      }
      if (wo.status === 'done') advanceProject(s, wo);
    }
  }

  async function complianceDone(s, cw) {
    const wo = s.workOrders.find((w) => w.id === cw.complianceFor);
    if (!wo || wo.status !== 'compliance') return;
    if (rng() < 0.12 && !wo.complianceFailed) {
      const why = pick(rng, COMPLIANCE_FAILS);
      wo.complianceFailed = true;
      cw.resultText = `Failed: ${why}. Sent back for a fix.`;
      Object.assign(wo, { status: 'queued', preferAgent: wo.assignee, hours: wo.hours / 3, reworked: true });
      if (s.usage?.[wo.assignee]) s.usage[wo.assignee].sentBack++;
      wo.history.push({ at: s.clock.label, what: `Compliance failed it: ${why}` });
      s.brain.notes.push({ id: uid('note'), kind: 'lesson', dept: wo.dept, at: s.clock.label, by: 'Lex (Compliance)', text: `Compliance lesson: ${why}.` });
      return;
    }
    cw.resultText = 'Passed: disclosures, platform rules, claims and trademarks.';
    if (s.usage?.[wo.assignee]) s.usage[wo.assignee].passed++;
    wo.history.push({ at: s.clock.label, what: `${byId.get(cw.assignee)?.name || 'Compliance'}: compliance check passed` });
    const r = await gateway.callTool({ agent: managerFor(wo), tool: wo.outward, business: wo.business, tainted: wo.tainted, args: { task: wo.title, amountUsd: wo.amountUsd }, summary: `${wo.title}: ${wo.resultText}` });
    if (r.status === 'pending_approval') { wo.status = 'awaiting_approval'; wo.approvalId = r.approvalId; wo.history.push({ at: s.clock.label, what: 'Waiting for Shaun’s approval' }); }
    else if (r.status === 'denied') { wo.status = 'blocked'; wo.history.push({ at: s.clock.label, what: `Blocked by the gateway: ${r.reason}` }); }
    else wo.status = 'done';
    if (wo.status === 'done') advanceProject(s, wo);
    else if (wo.status === 'blocked') closeProject(s, wo, 'blocked');
  }

  // when a stage finishes, the next one is filed; the outward stage closes the project
  function advanceProject(s, w) {
    if (!w.projectId) return;
    const p = (s.projects || []).find((x) => x.id === w.projectId);
    if (!p || p.status !== 'open' || p.current !== w.id) return;
    p.stage++;
    if (p.stage >= p.stages.length) { p.status = 'shipped'; p.closedDay = s.clock.day; return; }
    const b = businesses.find((x) => x.id === p.business);
    if (b && effective(s.killSwitches, 'business', b.id) === 'run') fileStage(s, b, p);
  }
  const closeProject = (s, w, status) => { const p = (s.projects || []).find((x) => x.id === w.projectId); if (p && p.status === 'open') { p.status = status; p.closedDay = s.clock.day; } };

  // Outward tools are called on behalf of the department; use the department manager if allowed, else the assignee.
  const managerFor = (wo) => { const m = byId.get(wo.manager); return m && m.tools.includes(wo.outward) ? m.id : wo.assignee; };

  // work waiting on Shaun moves on as soon as he decides
  function syncApprovals(s) {
    for (const w of s.workOrders.filter((x) => x.status === 'awaiting_approval')) {
      const ap = s.approvals.find((x) => x.id === w.approvalId);
      if (!ap || ap.status === 'pending') continue;
      w.status = ap.status === 'approved' ? 'done' : ap.status === 'expired' ? 'expired' : 'rejected';
      w.history.push({ at: s.clock.label, what: `Shaun ${ap.status} it` });
      if (w.projectId) closeProject(s, w, ap.status === 'approved' ? 'shipped' : ap.status);
    }
  }

  // ---------- free agents wander ----------
  function wander(s) {
    const free = workers.filter((a) => A(s, a.id).status === 'idle' || (A(s, a.id).status === 'home' && isWorkHours(s)));
    for (const a of free) {
      const st = A(s, a.id);
      st.status = 'idle';
      if (st.location !== 'desk' && st.location !== 'home' && rng() < 0.6) continue; // keep doing what they're doing for a bit
      if (st.chatWith && st.location === 'chat' && rng() < 0.6) continue;
      const mate = free.find((b) => b.id !== a.id && buildingOf(b) === buildingOf(a) && A(s, b.id).status === 'idle' && !A(s, b.id).chatWith);
      if (mate && rng() < 0.4) {
        const topic = pick(rng, CHATS);
        Object.assign(st, { location: 'chat', chatWith: mate.id, activity: `Chatting with ${mate.name} about ${topic}` });
        Object.assign(A(s, mate.id), { location: 'chat', chatWith: a.id, activity: `Chatting with ${a.name} about ${topic}` });
      } else {
        const [loc, act] = pick(rng, IDLE_SPOTS);
        if (st.chatWith) { const m = A(s, st.chatWith); if (m.chatWith === a.id) Object.assign(m, { chatWith: null, location: 'breakroom' }); }
        Object.assign(st, { location: loc, chatWith: null, activity: act });
      }
    }
  }

  // Managers stay at their desks in work hours: reviewing, planning, or writing the day's report.
  function managers(s) {
    for (const m of agents.filter((a) => a.manager)) {
      const st = A(s, m.id);
      if (!isWorkHours(s)) { if (m.id !== 'mayor') Object.assign(st, { status: 'home', location: 'home', activity: 'Gone home' }); continue; }
      const mine = s.workOrders.filter((w) => w.manager === m.id && ['in_progress', 'review'].includes(w.status));
      const inReview = mine.filter((w) => w.status === 'review').length;
      Object.assign(st, mine.length
        ? { status: 'working', location: 'desk', activity: inReview ? `Reviewing ${inReview} piece(s) of work` : `Overseeing ${mine.length} task(s)` }
        : { status: 'idle', location: 'desk', activity: pick(rng, ['Planning tomorrow', 'Reading The Brain', 'Checking the numbers', 'Answering the Mayor']) });
      if (m.id === 'mayor') Object.assign(st, { status: 'working', location: 'desk', activity: 'Watching the town from the command center' });
    }
  }

  const isWorkHours = (s) => s.clock.minute >= WORK_START && s.clock.minute < WORK_END;

  // ---------- money (mock) ----------
  function revenue(s) {
    const growth = Math.min(3, 1 + s.clock.day * 0.05);
    const add = (business, channel, usd, note) => {
      s.ledger.push({ id: uid('led'), simDay: s.clock.day, at: s.clock.label, business, kind: 'revenue', channel, amountUsd: +usd.toFixed(2), mock: true, note });
    };
    for (const b of businesses) {
      if (effective(s.killSwitches, 'business', b.id) !== 'run') continue;
      if (b.id === 'digital-kdp') { if (rng() < 0.35 * growth) add(b.id, pick(rng, ['kdp', 'etsy', 'gumroad']), 2 + rng() * 7, 'Book or printable sale'); }
      if (b.id === 'affiliate') { if (rng() < 0.3 * growth) add(b.id, pick(rng, ['amazon-associates', 'impact']), 1 + rng() * 18, 'Affiliate commission'); }
      if (b.id === 'ads-studio') { if (rng() < 0.002 * growth) add(b.id, 'stripe-retainers', pick(rng, [750, 1000, 1500]), 'New retainer signed (mock)'); }
    }
  }

  // ---------- trading: one paper day per sim day ----------
  function tradeDay(s) {
    s.desksLive ||= {};
    for (const desk of config.trading.desks) {
      const d = desks()[desk.id];
      if (!d?.paper?.curve?.length) { const pm0 = `${desk.id}-portfolio-manager`; screen(s, pm0, 'Market close: no live strategy on this desk, staying flat in cash'); continue; }
      const live = (s.desksLive[desk.id] ||= { idx: 0, equity: d.paper.startingEquity, start: d.paper.startingEquity, peak: d.paper.startingEquity, drawdownPct: 0, dayPct: 0, history: [] });
      if (effective(s.killSwitches, 'desk', desk.id) !== 'run') { live.dayPct = 0; continue; }
      const c = d.paper.curve;
      const i = live.idx % (c.length - 1);
      const r = c[i + 1].equity / c[i].equity - 1;
      live.idx++;
      live.equity *= 1 + r;
      live.peak = Math.max(live.peak, live.equity);
      live.drawdownPct = (1 - live.equity / live.peak) * 100;
      live.dayPct = r * 100;
      live.dayZar = live.equity - live.equity / (1 + r);
      const loops = Math.floor((live.idx - 1) / (c.length - 1));
      live.trades = loops * (d.paper.tradesCount || 0) + (d.paper.exitDates || []).filter((x) => x <= c[i + 1].date).length;
      live.history.push({ day: s.clock.day, barDate: c[i + 1].date, equity: +live.equity.toFixed(2), dayPct: +live.dayPct.toFixed(3) });
      if (live.history.length > 120) live.history.shift();
      const pm = `${desk.id}-portfolio-manager`;
      screen(s, pm, `Market close (replaying ${c[i + 1].date}): desk ${live.dayPct >= 0 ? '+' : ''}${live.dayPct.toFixed(2)}%`);
    }
  }

  // ---------- end of day ----------
  function endOfDay(s) {
    const day = s.clock.day;
    const depts = new Map();
    for (const a of workers) {
      const st = A(s, a.id);
      if (!st.doneToday.length) continue;
      const key = a.dept === 'wall-street' ? (a.desk ? `wall-street:${a.desk}` : 'wall-street') : a.dept === 'business' ? `business:${a.business}` : a.dept;
      if (!depts.has(key)) depts.set(key, []);
      depts.get(key).push({ agent: a.name, items: st.doneToday });
    }
    for (const [key, items] of depts) s.reports.push(buildDeptReport({ s, config, agents, key, items, day }));
    // the cyber team always reports: a quiet day is worth knowing too
    s.reports.push(buildDeptReport({ s, config, agents, key: 'cyber', items: [], day, security: s.cyberToday || [] }));
  }

  function eveningBriefs(s) {
    const day = s.clock.day;
    s.reports.push(buildRndReport({ s, agents, day }));
    if (isSunday(day)) s.reports.push(buildWeeklyTradingReview({ s, config, day, desks: desks() }));
    const brief = buildMayorBrief({ s, config, day, desks: desks() });
    s.reports.push(brief);
    if (brains?.wants('mayor')) {
      brief.live = 'thinking';
      screen(s, 'mayor', 'Writing tonight\'s brief for Shaun (Claude)…');
      const done = (fn) => store.update((st) => { const r = st.reports.find((x) => x.id === brief.id); if (r) fn(st, r); });
      brains.mayorBrief(brief).then((r) => done((st, rep) => {
        if (r.ok) { rep.narrative = r.text; rep.live = 'done'; rep.liveModel = r.model; rep.liveCostUsd = r.costUsd; screen(st, 'mayor', `Brief written ($${r.costUsd.toFixed(3)})`); }
        else { rep.live = 'failed'; rep.liveError = r.reason; }
      })).catch((e) => done((st, rep) => { rep.live = 'failed'; rep.liveError = String(e?.message || e).slice(0, 120); }));
    }
    if (s.reports.length > 400) s.reports.splice(0, s.reports.length - 400);
  }

  function goHome(s) {
    for (const a of workers) {
      const st = A(s, a.id);
      if (st.status === 'working') continue;
      const nightShift = a.id === 'cyber-gateway-sentinel' || a.id === 'cyber-health-monitor';
      Object.assign(st, nightShift ? { status: 'idle', location: 'desk', activity: 'Night shift: watching the gateway', chatWith: null } : { status: 'home', location: 'home', activity: 'Gone home', chatWith: null });
    }
  }

  function startDay(s) {
    s.clock.day++;
    for (const a of workers) A(s, a.id).doneToday = [];
    s.spendToday = {};
    s.cyberToday = [];
    s.cyber && (s.cyber.denialsToday = {});
    for (const [id, l] of Object.entries(s.desksLive || {})) l.dayPct = 0;
    expireApprovals(s);
    prune(s);
  }

  // Approvals Shaun hasn't answered in N sim days expire, and their work closes, so the queue never rots.
  function expireApprovals(s) {
    const maxAge = config.approvals.expireAfterSimDays ?? 2;
    for (const ap of s.approvals.filter((x) => x.status === 'pending' && x.simDay != null && s.clock.day - x.simDay > maxAge)) {
      ap.status = 'expired';
      const w = s.workOrders.find((x) => x.approvalId === ap.id);
      if (w) { w.status = 'expired'; w.history.push({ at: s.clock.label, what: `Approval expired after ${maxAge} days; the GM can re-file it` }); closeProject(s, w, 'expired'); }
    }
  }

  // Keep state small: finished work, old outputs and old notes are trimmed (reports keep their own copy).
  function prune(s) {
    const keepFrom = s.clock.day - 3;
    s.workOrders = s.workOrders.filter((w) => OPEN.includes(w.status) || w.status === 'blocked' ? true : (w.createdDay ?? 0) >= keepFrom);
    if (s.outputs.length > 300) s.outputs.splice(0, s.outputs.length - 300);
    if (s.brain.notes.length > 400) s.brain.notes = s.brain.notes.filter((x, i, arr) => x.status === 'new' || x.status === 'testing' || i >= arr.length - 300);
    if (s.approvals.length > 200) s.approvals = s.approvals.filter((x, i, arr) => x.status === 'pending' || i >= arr.length - 150);
    s.projects = (s.projects || []).filter((p) => p.status === 'open' || (p.closedDay ?? 0) >= keepFrom);
    for (const a of Object.values(s.agents)) if (a.screen?.length > 40) a.screen.splice(0, a.screen.length - 40);
  }

  // ---------- rare events that show the safety systems working ----------
  async function chaos(s) {
    if (!isWorkHours(s) || rng() > 0.01) return;
    const rogue = pick(rng, workers.filter((a) => !a.tools.includes('ads.set_budget') && a.dept !== 'cyber'));
    screen(s, rogue.id, 'Trying to raise an ad budget (confused by a bad instruction)');
    await gateway.callTool({ agent: rogue.id, tool: 'ads.set_budget', business: 'ads-studio', args: { amountUsd: 500 } });
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const s = store.get();
      const c = s.clock;
      const prev = c.minute;
      const step = c.minute >= WORK_END + 60 || c.minute < WORK_START - 60 ? 60 : 10;
      c.minute += step;
      c.tick++;
      if (c.minute >= 24 * 60) { c.minute -= 24 * 60; }
      const crossed = (m) => (prev < m && c.minute >= m) || (prev > c.minute && c.minute >= m);
      if (crossed(WORK_START)) { startDay(s); fileWork(s, 'morning'); }
      if (crossed(11 * 60)) fileWork(s, 'late');
      if (crossed(14 * 60)) fileWork(s, 'afternoon');
      c.label = fmtClock(c);
      if (isWorkHours(s)) { assign(s); await work(s); await review(s); wander(s); await chaos(s); }
      else await work(s);
      managers(s);
      if (c.minute % 60 === 0 || step === 60) revenue(s);
      if (crossed(16 * 60)) tradeDay(s);
      if (crossed(WORK_END)) { endOfDay(s); goHome(s); }
      if (crossed(WORK_END + 30)) eveningBriefs(s);
      if (crossed(23 * 60 + 30)) {
        for (const d of config.trading.desks) screen(s, `${d.id}-portfolio-manager`, 'Nightly re-rank 23:30: leaderboard unchanged (promotion needs Shaun on Sunday)');
        backup(s.clock.day);
        screen(s, 'cyber-health-monitor', 'Nightly state backup taken (last 7 kept)');
      }
      syncApprovals(s);
      store.update(() => {});
      cyber.sweep();
    } finally { busy = false; }
  }

  return { tick, fileWork: () => store.update(fileWork) };
}
