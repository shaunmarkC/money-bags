// Kill switches. Enforced in the tool gateway, so an agent cannot route around them.
//   run     : normal
//   paused  : no new work starts; anything waiting stays queued; reversible
//   stopped : queued work is cancelled and pending approvals are withdrawn
//   killed  : trading desks only: flatten paper positions, cancel orders, stop the desk
// Global switch overrides everything. Only Shaun can resume (move a switch back to run) or kill.
// The cybersecurity team and managers may only pause or stop.

export const LEVELS = ['run', 'paused', 'stopped', 'killed'];
const ORDER = { run: 0, paused: 1, stopped: 2, killed: 3 };

export function initialSwitches(config) {
  return {
    global: 'run',
    businesses: Object.fromEntries(config.businesses.filter((b) => !b.empty).map((b) => [b.id, 'run'])),
    desks: Object.fromEntries(config.trading.desks.map((d) => [d.id, 'run'])),
  };
}

/** Effective state for a business or desk: the stricter of its own switch and the global one. */
export function effective(sw, scope, id) {
  const own = scope === 'global' ? 'run' : (scope === 'desk' ? sw.desks[id] : sw.businesses[id]) ?? 'run';
  return ORDER[sw.global] > ORDER[own] ? sw.global : own;
}

/**
 * Change a switch. `actor` is 'shaun' or an agent id. Returns {ok, error?, from, to}.
 * Agents may only make things stricter, never looser, and never 'killed'.
 */
export function setSwitch(sw, { scope, id, level, actor }) {
  if (!LEVELS.includes(level)) return { ok: false, error: `Unknown level ${level}` };
  if (level === 'killed' && scope === 'business') return { ok: false, error: 'Kill is for trading desks; use stop for a business' };
  const get = () => (scope === 'global' ? sw.global : scope === 'desk' ? sw.desks[id] : sw.businesses[id]);
  const from = get();
  if (from === undefined) return { ok: false, error: `No ${scope} called ${id}` };
  if (actor !== 'shaun') {
    if (level === 'killed') return { ok: false, error: 'Only Shaun can kill' };
    if (ORDER[level] < ORDER[from]) return { ok: false, error: 'Only Shaun can resume' };
  }
  if (scope === 'global') sw.global = level;
  else if (scope === 'desk') sw.desks[id] = level;
  else sw.businesses[id] = level;
  return { ok: true, from, to: level };
}
