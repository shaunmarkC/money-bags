// The tool gateway: the ONLY way an agent touches the outside world.
// Every call goes through these checks, in order:
//   1. the agent exists and the tool is on its department's allowlist
//   2. kill switches (global, business, desk)
//   3. tainted input (web content that scored as prompt injection) cannot drive an outward action
//   4. budget caps (per business and per category, monthly)
//   5. approval rules: spend, publish, client email, live orders and leaderboard promotion wait for Shaun
//   6. execute: mock adapter in mock mode; in live mode (whole town, or one tool listed in config.live.tools)
//      the vault lends the key for this one call. Live model calls also have a daily cap in real dollars.
// Every call, allowed or not, is written to the audit log with secrets redacted.

import { effective } from '../command/killswitch.js';
import { redact, looksSecret } from './redact.js';
import { uid } from '../core/store.js';

// approval: which approval rule applies (null = free). service: which vault key a live call needs.
export const TOOLS = {
  'web.search': { approval: null, outward: false, service: null, costUsd: 0 },
  'web.read': { approval: null, outward: false, service: null, costUsd: 0 },
  'youtube.search': { approval: null, outward: false, service: 'youtube', costUsd: 0 },
  'social.search': { approval: null, outward: false, service: null, costUsd: 0 },
  'brain.read': { approval: null, outward: false, service: null, costUsd: 0 },
  'brain.write': { approval: null, outward: false, service: null, costUsd: 0 },
  'brain.think': { approval: null, outward: false, service: 'anthropic', category: 'models' }, // a real Claude call when live
  'draft.create': { approval: null, outward: false, service: 'anthropic', costUsd: 0.02, category: 'models' },
  'image.generate': { approval: null, outward: false, service: 'image_gen', costUsd: 0.04, category: 'tools' },
  'video.generate': { approval: null, outward: false, service: 'image_gen', costUsd: 0.25, category: 'tools' },
  'social.schedule': { approval: 'publish', outward: true, service: 'pinterest' },
  'social.publish': { approval: 'publish', outward: true, service: 'youtube' },
  'email.draft': { approval: null, outward: false, service: null },
  'email.send_newsletter': { approval: 'publish', outward: true, service: 'email' },
  'email.client': { approval: 'client_email', outward: true, service: 'email' },
  'ads.draft': { approval: null, outward: false, service: null },
  'ads.launch': { approval: 'spend', outward: true, service: 'meta_ads', category: 'ads' },
  'ads.set_budget': { approval: 'spend', outward: true, service: 'meta_ads', category: 'ads' },
  'ads.read': { approval: null, outward: false, service: 'meta_ads' },
  'stripe.read': { approval: null, outward: false, service: 'stripe' },
  'shopify.read': { approval: null, outward: false, service: 'shopify' },
  'kdp.read': { approval: null, outward: false, service: 'kdp' },
  'kdp.upload': { approval: 'publish', outward: true, service: 'kdp' },
  'etsy.read': { approval: null, outward: false, service: 'etsy' },
  'gumroad.read': { approval: null, outward: false, service: 'gumroad' },
  'affiliate.read': { approval: null, outward: false, service: 'affiliate' },
  'code.write': { approval: null, outward: false, service: 'anthropic', costUsd: 0.05, category: 'models' },
  'code.test': { approval: null, outward: false, service: null },
  'support.reply': { approval: 'support_reply', outward: true, service: 'email' },
  'store.read': { approval: null, outward: false, service: 'etsy' },
  'links.check': { approval: null, outward: false, service: null },
  'ledger.read': { approval: null, outward: false, service: null },
  'backtest.run': { approval: null, outward: false, service: null },
  'broker.paper_order': { approval: null, outward: false, service: null },
  'broker.live_order': { approval: 'live_order', outward: true, service: 'broker' },
  'trading.promote': { approval: 'promote_leaderboard', outward: false, service: null },
  'security.scan': { approval: null, outward: false, service: null },
  'security.pause': { approval: null, outward: false, service: null },
  'security.stop': { approval: null, outward: false, service: null },
};

const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
/** Is this tool running for real? The whole town in live mode, or just the tools Shaun listed. */
export const isLiveTool = (config, tool) => config.mode === 'live' || (config.live?.tools || []).includes(tool);
/** Long model answers stay in the work order; the audit log keeps a short copy. */
const auditView = (r) => (r && typeof r.text === 'string' && r.text.length > 400 ? { ...r, text: `${r.text.slice(0, 400)}…`, sources: undefined } : r);
/** Which budget pot a call spends from. Desk work belongs to Wall Street; anything without an owner is shared. */
export const budgetKey = (call) => call.business || (call.desk ? 'wall-street' : 'shared');

export function createGateway({ config, store, vault, agents, adapters = {}, now = () => new Date() }) {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const listeners = [];

  function audit(entry) {
    const e = redact({ id: uid('aud'), t: now().toISOString(), ...entry });
    store.update((s) => {
      s.audit.push(e); if (s.audit.length > 800) s.audit.splice(0, s.audit.length - 800);
      if (e.agent) { const u = ((s.usage ||= {})[e.agent] ||= { tasks: 0, toolCalls: 0, denied: 0, blocked: 0, spendUsd: 0, tokens: 0, sentBack: 0, passed: 0 }); u.toolCalls++; if (e.outcome === 'denied') u.denied++; if (e.outcome === 'blocked') u.blocked++; u.spendUsd += e.costUsd || 0; }
    });
    listeners.forEach((fn) => fn(e));
    return e;
  }

  function spendSoFar(s, business, category) {
    const m = s.spend[monthKey(now())] || { byBusiness: {}, byCategory: {}, total: 0 };
    return { biz: m.byBusiness[business] || 0, cat: m.byCategory[category] || 0, total: m.total || 0 };
  }

  function recordSpend(business, category, usd, live = false) {
    if (!usd) return;
    store.update((s) => {
      const k = monthKey(now());
      const m = (s.spend[k] ||= { byBusiness: {}, byCategory: {}, total: 0 });
      m.byBusiness[business] = (m.byBusiness[business] || 0) + usd;
      m.byCategory[category] = (m.byCategory[category] || 0) + usd;
      m.total += usd;
      s.ledger.push({ id: uid('led'), t: now().toISOString(), simDay: s.clock?.day, business, kind: 'cost', channel: category, amountUsd: +usd.toFixed(4), mock: !live });
      s.spendToday ||= {};
      s.spendToday[business] = (s.spendToday[business] || 0) + usd;
    });
  }

  function deny(call, reason, code) {
    const e = audit({ agent: call.agent, tool: call.tool, business: call.business, desk: call.desk, outcome: 'denied', code, reason, args: call.args });
    return { status: 'denied', code, reason, auditId: e.id };
  }

  async function execute(call, spec) {
    let usd = call.args?.amountUsd ?? spec.costUsd ?? 0;
    let result;
    const live = isLiveTool(config, call.tool) && !!spec.service;
    if (!live) {
      result = adapters[call.tool] ? await adapters[call.tool](call.args, call) : { ok: true, mock: true, note: `${call.tool} simulated` };
    } else {
      // Live mode: the key exists only inside this callback; it is never returned or logged.
      const liveFn = adapters[`live:${call.tool}`];
      if (!liveFn) return deny(call, `Live adapter for ${call.tool} is not wired yet`, 'not_wired');
      if (!vault.has(spec.service)) return deny(call, `No ${spec.service} key in the vault yet`, 'no_key');
      try {
        result = await vault.borrow(spec.service, (key) => liveFn(call.args, key));
      } catch (err) {
        const e = audit({ agent: call.agent, tool: call.tool, business: call.business, desk: call.desk, outcome: 'error', code: 'live_error', reason: String(err?.message || err).slice(0, 200) });
        return { status: 'error', code: 'live_error', reason: e.reason, auditId: e.id };
      }
      // live model calls report what they really cost; that replaces the estimate
      if (typeof result?.costUsd === 'number') usd = result.costUsd;
      store.update((s) => { const k = dayKey(now()); s.liveSpend ||= {}; s.liveSpend[k] = +(((s.liveSpend[k] || 0) + usd).toFixed(5)); });
    }
    if (looksSecret(JSON.stringify(result ?? ''))) {
      audit({ agent: call.agent, tool: call.tool, outcome: 'blocked', code: 'secret_in_output', reason: 'Tool output contained something secret-shaped; withheld from the agent' });
      return { status: 'blocked', code: 'secret_in_output' };
    }
    recordSpend(budgetKey(call), spec.category || 'tools', usd, live);
    const e = audit({ agent: call.agent, tool: call.tool, business: call.business, desk: call.desk, outcome: 'ok', costUsd: usd, live, args: call.args, result: auditView(result) });
    return { status: 'ok', result: redact(result), auditId: e.id };
  }

  /**
   * call = { agent, tool, args, business?, desk?, tainted?, approvedBy? }
   */
  async function callTool(call) {
    const agent = byId.get(call.agent);
    const spec = TOOLS[call.tool];
    if (!agent) return deny(call, 'Unknown agent', 'unknown_agent');
    if (!spec) return deny(call, 'Unknown tool', 'unknown_tool');
    if (!agent.tools.includes(call.tool)) return deny(call, `${agent.role} is not allowed to use ${call.tool}`, 'not_allowlisted');
    const s = store.get();
    if (s.suspended?.[agent.id]) return deny(call, 'Agent is suspended by the cybersecurity team', 'suspended');

    const sw = s.killSwitches;
    if (sw.global !== 'run' && !call.tool.startsWith('security.')) return deny(call, `Global switch is ${sw.global}`, 'killswitch');
    if (call.business && effective(sw, 'business', call.business) !== 'run') return deny(call, `${call.business} is ${effective(sw, 'business', call.business)}`, 'killswitch');
    if (call.desk && effective(sw, 'desk', call.desk) !== 'run') return deny(call, `${call.desk} desk is ${effective(sw, 'desk', call.desk)}`, 'killswitch');

    if (call.tainted && spec.outward) return deny(call, 'Input came from content flagged for prompt injection; outward actions are blocked', 'tainted');
    if (spec.outward && looksSecret(JSON.stringify(call.args ?? ''))) return deny(call, 'Outgoing content contains something secret-shaped', 'secret_in_args');

    const usd = call.args?.amountUsd ?? spec.costUsd ?? 0;
    const liveCall = isLiveTool(config, call.tool) && !!spec.service;
    if (usd > 0 && liveCall) {
      // real money on real calls: checked against real spend only (simulated mock spend never blocks it)
      const dailyCap = config.live?.dailyCapUsd, monthCap = config.live?.monthlyCapUsd;
      const live = s.liveSpend || {};
      const today = live[dayKey(now())] || 0;
      const month = Object.entries(live).filter(([k]) => k.startsWith(monthKey(now()))).reduce((a, [, v]) => a + v, 0);
      if (dailyCap != null && today + usd > dailyCap) return deny(call, `Today's live API cap of $${dailyCap} would be exceeded ($${today.toFixed(2)} spent)`, 'daily_cap');
      if (monthCap != null && month + usd > monthCap) return deny(call, `This month's live API cap of $${monthCap} would be exceeded ($${month.toFixed(2)} spent)`, 'budget');
    } else if (usd > 0) {
      // budget owner: the business, else Wall Street for desk work, else the shared pot (R&D, cyber, finance...)
      const biz = budgetKey(call);
      const cap = config.budget.byBusiness[biz];
      const catCap = config.budget.byCategory[spec.category || 'tools'];
      const so = spendSoFar(s, biz, spec.category || 'tools');
      if (cap != null && so.biz + usd > cap) return deny(call, `Monthly budget for ${biz} would be exceeded ($${(so.biz + usd).toFixed(2)} of $${cap})`, 'budget');
      if (catCap != null && so.cat + usd > catCap) return deny(call, `Monthly ${spec.category} budget would be exceeded`, 'budget');
      if (so.total + usd > config.budget.monthlyTotalUsd) return deny(call, 'Monthly total budget would be exceeded', 'budget');
    }

    if (spec.approval && config.approvals.required.includes(spec.approval) && call.approvedBy !== 'shaun') {
      const ap = { id: uid('apr'), t: now().toISOString(), simDay: s.clock?.day, status: 'pending', rule: spec.approval, agent: agent.id, agentName: agent.name, dept: agent.dept, business: call.business, desk: call.desk, tool: call.tool, summary: call.summary || `${agent.role} wants to ${call.tool}`, amountUsd: usd || undefined, call: redact({ ...call, approvedBy: undefined }) };
      store.update((st) => st.approvals.push(ap));
      audit({ agent: agent.id, tool: call.tool, business: call.business, desk: call.desk, outcome: 'pending_approval', approvalId: ap.id, args: call.args });
      return { status: 'pending_approval', approvalId: ap.id };
    }
    return execute(call, spec);
  }

  /** Shaun approves or rejects. Approved calls re-run every check above except the approval itself. */
  async function decide(approvalId, decision) {
    const ap = store.get().approvals.find((a) => a.id === approvalId);
    if (!ap || ap.status !== 'pending') return { ok: false, error: 'No pending approval with that id' };
    store.update(() => { ap.status = decision === 'approve' ? 'approved' : 'rejected'; ap.decidedAt = now().toISOString(); });
    audit({ agent: 'shaun', tool: ap.tool, outcome: ap.status, approvalId });
    if (ap.status !== 'approved') return { ok: true, status: ap.status };
    const res = await callTool({ ...ap.call, approvedBy: 'shaun' });
    store.update(() => { ap.result = res.status; });
    return { ok: true, status: ap.status, result: res };
  }

  return { callTool, decide, audit, onAudit: (fn) => listeners.push(fn) };
}
