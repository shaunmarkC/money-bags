import { test } from 'node:test';
process.env.MB_NO_LIVE = '1'; // never make real Claude calls from tests, even if a key is in the app folder
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createWorld } from '../src/core/world.js';
import { stateView, agentView } from '../src/command/summary.js';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const config = JSON.parse(readFileSync(path.join(ROOT, 'config/world.json')));

test('a few town days: work, breaks, reports to the Mayor, R&D, cyber', async () => {
  const stateDir = mkdtempSync(path.join(tmpdir(), 'mb-town-'));
  const world = createWorld({ rootDir: ROOT, config, stateDir, fresh: true });
  let sawWorking = false, sawFreeAway = false, sawManagerAtDesk = false;
  for (let i = 0; i < 260; i++) {
    await world.sim.tick();
    const v = stateView(world);
    const people = v.buildings.flatMap((b) => b.people || []);
    if (people.some((p) => p.status === 'working' && p.location === 'desk')) sawWorking = true;
    if (people.some((p) => p.status === 'idle' && !p.manager && ['breakroom', 'coffee', 'chat', 'water', 'window'].includes(p.location))) sawFreeAway = true;
    if (people.some((p) => p.manager && p.location === 'desk' && p.status !== 'home')) sawManagerAtDesk = true;
    // free workers never sit at a desk during the day (except the cyber night shift)
    if (v.clock.minute >= 8 * 60 && v.clock.minute < 18 * 60) for (const p of people.filter((x) => !x.manager && x.status === 'idle')) assert.notEqual(p.location, 'desk', `${p.id} idling at a desk`);
  }
  assert.ok(sawWorking && sawFreeAway && sawManagerAtDesk);
  const s = world.store.get();
  const day1 = s.reports.filter((r) => r.day === 1);
  assert.ok(day1.some((r) => r.type === 'mayor'), 'Mayor brief');
  assert.ok(day1.some((r) => r.type === 'rnd' && r.lines.length >= 10), 'R&D report with a finding per researcher');
  assert.ok(day1.some((r) => r.type === 'security'), 'cyber report');
  for (const r of day1.filter((x) => x.type === 'department')) assert.ok(r.lines.length > 0, `${r.title} reported with no work`);
  const brief = day1.find((r) => r.type === 'mayor');
  for (const k of ['urgent', 'money', 'spend', 'trading', 'progress', 'reports']) assert.ok(k in brief, `brief missing ${k}`);
  // a working agent's PC shows what it's doing
  const busy = Object.entries(s.agents).find(([, a]) => a.status === 'working' && a.woId);
  if (busy) assert.ok(agentView(world, busy[0]).task.title);
});

test('operations: projects flow stage to stage, compliance is a real step, approvals expire, finance and experiments run', async () => {
  const stateDir = mkdtempSync(path.join(tmpdir(), 'mb-ops-'));
  const world = createWorld({ rootDir: ROOT, config, stateDir, fresh: true });
  let sawCompliance = false;
  for (let i = 0; i < 420; i++) {
    await world.sim.tick();
    if (world.store.get().workOrders.some((w) => w.dept === 'compliance' && w.complianceFor)) sawCompliance = true;
  }
  const s = world.store.get();
  assert.ok(sawCompliance, 'outward work went through a compliance work order');
  assert.ok(s.projects.some((p) => p.stage > 0), 'a project moved to its next stage');
  assert.ok(s.approvals.some((a) => a.status === 'expired'), 'old approvals expire');
  assert.ok(s.approvals.filter((a) => a.status === 'pending').every((a) => s.clock.day - a.simDay <= config.approvals.expireAfterSimDays), 'nothing pending past its expiry');
  assert.ok(s.reports.some((r) => r.dept === 'finance'), 'finance reported');
  assert.ok(s.brain.notes.some((n) => n.kind === 'experiment'), 'an R&D idea was run as an experiment');
  assert.ok(s.reports.some((r) => r.business), 'a business HQ reported');
});

test('normal work never trips the allowlist (only the deliberate chaos drill does)', async () => {
  const stateDir = mkdtempSync(path.join(tmpdir(), 'mb-allow-'));
  const world = createWorld({ rootDir: ROOT, config, stateDir, fresh: true });
  for (let i = 0; i < 300; i++) await world.sim.tick();
  const bad = world.store.get().audit.filter((a) => a.code === 'not_allowlisted' && a.tool !== 'ads.set_budget');
  assert.deepEqual(bad.map((a) => `${a.agent} ${a.tool}`), []);
});
