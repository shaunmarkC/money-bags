// The cybersecurity team. Runs a sweep every tick. Responsible for everything running safely and well.
// Powers: raise incidents, suspend a single agent, pause or stop a business or desk.
// It can never resume, never kill, and never holds or reads a key value.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { looksSecret, injectionScore } from './redact.js';
import { setSwitch } from '../command/killswitch.js';
import { uid } from '../core/store.js';

export function createCyberTeam({ config, store, vault, rootDir, now = () => new Date() }) {
  let auditCursor = 0;

  function incident(s, { severity, agent, title, detail, action, key }) {
    // de-duplicate open incidents with the same key
    if (key && s.incidents.find((i) => i.key === key && i.status === 'open')) return null;
    const inc = { id: uid('inc'), t: now().toISOString(), simTime: s.clock?.label, severity, agent, title, detail, action: action || 'Logged', status: 'open', key };
    s.incidents.push(inc);
    if (s.incidents.length > 300) s.incidents.splice(0, s.incidents.length - 300);
    s.cyberToday = s.cyberToday || [];
    s.cyberToday.push({ agent, title, severity });
    return inc;
  }

  function pause(s, scope, id, why) {
    const r = setSwitch(s.killSwitches, { scope, id, level: 'paused', actor: 'cyber-ciso' });
    return r.ok && r.from !== 'paused' ? ` CISO paused ${scope} ${id}: ${why}.` : '';
  }

  /** Key Custodian: vault posture. Runs once at start and then hourly. */
  function keyCustodian(s) {
    if (vault.fileMode && vault.fileMode !== '600') incident(s, { severity: 'medium', agent: 'Key Custodian', key: 'secrets-mode', title: 'secrets.local.json is readable by other users', detail: `File mode is ${vault.fileMode}; should be 600. Run: chmod 600 secrets.local.json` });
    const gi = path.join(rootDir, '.gitignore');
    if (!existsSync(gi) || !readFileSync(gi, 'utf8').includes('secrets.local.json')) incident(s, { severity: 'high', agent: 'Key Custodian', key: 'gitignore', title: 'secrets.local.json is not git-ignored', detail: 'Add it to .gitignore before any commit' });
    if (config.mode === 'mock') s.cyber.keyNote = `Mock mode: ${vault.status().filter((x) => x.connected).length} of ${vault.status().length} services have a key in the vault; none are used`;
  }

  /** Gateway Sentinel: reads the audit log since last sweep. */
  function gatewaySentinel(s) {
    const fresh = s.audit.slice(Math.min(auditCursor, s.audit.length));
    auditCursor = s.audit.length;
    const day = s.cyber.denialsToday;
    for (const e of fresh) {
      if (e.outcome !== 'denied') continue;
      if (e.code === 'not_allowlisted') {
        day[e.agent] = (day[e.agent] || 0) + 1;
        const inc = incident(s, { severity: 'medium', agent: 'Gateway Sentinel', title: `${e.agent} tried a tool it is not allowed to use`, detail: `${e.tool}: ${e.reason}`, action: 'Blocked by the gateway' });
        if (day[e.agent] >= 2 && !s.suspended[e.agent]) {
          s.suspended[e.agent] = { by: 'Gateway Sentinel', at: now().toISOString(), why: 'Repeated attempts to use tools outside its allowlist' };
          if (inc) inc.action = 'Blocked; agent suspended until Shaun reviews it';
        }
      }
      if (e.code === 'tainted') incident(s, { severity: 'high', agent: 'Gateway Sentinel', title: 'Tainted content tried to drive an outward action', detail: `${e.agent} → ${e.tool}`, action: 'Blocked by the gateway' });
      if (e.code === 'secret_in_args') incident(s, { severity: 'high', agent: 'Secret Scanner', title: 'Outgoing content contained a secret-shaped string', detail: `${e.agent} → ${e.tool}`, action: 'Blocked by the gateway' });
    }
    // spend velocity: more than 40% of any business's monthly cap in one sim day
    for (const [biz, cap] of Object.entries(config.budget.byBusiness)) {
      const today = s.spendToday?.[biz] || 0;
      if (today > cap * 0.4) incident(s, { severity: 'high', agent: 'Gateway Sentinel', key: `spend-${biz}-${s.clock.day}`, title: `${biz} spent ${Math.round((today / cap) * 100)}% of its monthly cap today`, detail: 'Spend velocity alarm', action: 'Logged.' + (biz === 'wall-street' ? '' : pause(s, 'business', biz, 'spend velocity')) });
    }
  }

  /** Secret Scanner: everything an agent wrote since last sweep, plus The Brain and reports. */
  function secretScanner(s) {
    for (const o of s.outputs.filter((x) => !x.scanned)) {
      o.scanned = true;
      if (looksSecret(o.text)) { o.text = '[withheld by Secret Scanner]'; incident(s, { severity: 'high', agent: 'Secret Scanner', title: 'Secret-shaped text found in agent output', detail: `${o.agent}: output withheld`, action: 'Output replaced' }); }
    }
    for (const nObj of s.brain.notes.filter((x) => !x.scanned)) {
      nObj.scanned = true;
      if (looksSecret(nObj.text)) { nObj.text = '[withheld by Secret Scanner]'; incident(s, { severity: 'high', agent: 'Secret Scanner', title: 'Secret-shaped text found in The Brain', detail: nObj.id, action: 'Note scrubbed' }); }
    }
  }

  /** Injection Watch: called by the sim whenever an agent reads external content. */
  function scoreContent(s, { agent, source, text }) {
    const score = injectionScore(text);
    if (score > 0) incident(s, { severity: 'medium', agent: 'Injection Watch', title: 'Prompt injection found in fetched content', detail: `${agent} read ${source}; ${score} injection pattern(s). Content tainted: it can inform research but cannot trigger any outward action.`, action: 'Tainted' });
    return score > 0;
  }

  /** Health Monitor: stuck work, loss limits, drawdowns. */
  function healthMonitor(s) {
    for (const wo of s.workOrders.filter((w) => w.status === 'in_progress' && w.live !== 'thinking')) {
      if (s.clock.tick - wo.startedTick > wo.ticksNeeded * 3) incident(s, { severity: 'low', agent: 'Health Monitor', key: `stuck-${wo.id}`, title: `Work order looks stuck: ${wo.title}`, detail: `Assigned to ${wo.assignee}` });
    }
    for (const [deskId, d] of Object.entries(s.desksLive || {})) {
      const lim = config.trading.paper.maxDrawdownKillPct;
      if (d.drawdownPct > lim * 0.8) incident(s, { severity: 'high', agent: 'Health Monitor', key: `dd-${deskId}`, title: `${deskId} desk drawdown ${d.drawdownPct.toFixed(1)}% is close to the ${lim}% kill`, detail: 'Risk manager notified', action: 'Logged.' + pause(s, 'desk', deskId, 'near the drawdown kill') });
      if (d.dayPct < -config.trading.paper.dailyLossLimitPct) incident(s, { severity: 'medium', agent: 'Health Monitor', key: `dll-${deskId}-${s.clock.day}`, title: `${deskId} desk broke the ${config.trading.paper.dailyLossLimitPct}% daily loss limit`, detail: `Day P&L ${d.dayPct.toFixed(2)}%`, action: 'Desk paused for the rest of the day.' + pause(s, 'desk', deskId, 'daily loss limit') });
    }
  }

  /** CISO: overall posture. */
  function ciso(s) {
    const open = s.incidents.filter((i) => i.status === 'open');
    s.cyber.posture = open.some((i) => i.severity === 'high') ? 'red' : open.some((i) => i.severity === 'medium') ? 'amber' : 'green';
    s.cyber.openIncidents = open.length;
  }

  function sweep() {
    store.update((s) => {
      s.cyber ||= { denialsToday: {} };
      s.cyber.denialsToday ||= {};
      if (s.clock.tick % 6 === 0) keyCustodian(s);
      gatewaySentinel(s);
      secretScanner(s);
      healthMonitor(s);
      ciso(s);
      s.cyber.lastSweep = now().toISOString();
    });
  }

  return { sweep, scoreContent: (args) => { let r; store.update((s) => { r = scoreContent(s, args); }); return r; }, incident: (args) => store.update((s) => incident(s, args)) };
}
