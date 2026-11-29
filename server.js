// Money Bags: local dashboard + town simulation.
// Binds to 127.0.0.1 only. Every /api call needs the admin cookie, set by opening the one-time
// URL printed in the console. POSTs must be JSON and come from this origin (blocks CSRF).

import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorld } from './src/core/world.js';
import { stateView, agentView, tradingView, labView, boardsView } from './src/command/summary.js';
import { redact } from './src/security/redact.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'config/world.json'), 'utf8'));
const PORT = Number(process.env.PORT || 4321);
const HOST = '127.0.0.1';
const TOKEN = process.env.MB_ADMIN_TOKEN || randomBytes(24).toString('hex');
const TICK_MS = Number(process.env.MB_TICK_MS || 2000);

const world = createWorld({ rootDir: ROOT, config, fresh: process.argv.includes('--fresh'), log: (m) => console.log(m), research: !process.argv.includes('--no-research') });
let paused = false;
const loop = setInterval(() => { if (!paused) world.sim.tick().catch((e) => console.error('tick failed', redact(String(e)))); }, TICK_MS);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const cookie = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length === 2));
const authed = (req) => safeEq(cookie(req).mb_admin || '', TOKEN);

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, ...SECURITY_HEADERS, ...extra });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 1e5) throw new Error('Body too large'); }
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    // one-time login link: sets the cookie, then redirects to strip the token from the address bar
    if (url.pathname === '/' && url.searchParams.has('token')) {
      if (!safeEq(url.searchParams.get('token'), TOKEN)) return send(res, 403, 'Wrong token', 'text/plain');
      return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': `mb_admin=${TOKEN}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000` });
    }

    if (url.pathname.startsWith('/api/')) {
      if (!authed(req)) return send(res, 401, { error: 'Open the login link printed in the console' });
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        const okOrigin = !origin || origin === `http://${HOST}:${PORT}` || origin === `http://localhost:${PORT}`;
        if (!okOrigin || !(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 403, { error: 'Bad origin or content type' });
        const body = await readJson(req);
        return send(res, 200, await post(url.pathname, body));
      }
      return send(res, 200, get(url));
    }

    // static files from /public, plus DECISIONS.md
    const file = url.pathname === '/' ? 'index.html' : url.pathname === '/DECISIONS.md' ? '../DECISIONS.md' : url.pathname.slice(1);
    const full = path.resolve(ROOT, 'public', file);
    const allowed = full.startsWith(path.join(ROOT, 'public') + path.sep) || full === path.join(ROOT, 'DECISIONS.md');
    if (!allowed || !existsSync(full)) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, readFileSync(full), TYPES[path.extname(full)] || 'application/octet-stream');
  } catch (e) {
    return send(res, 500, { error: redact(String(e.message || e)) });
  }
});

function get(url) {
  const p = url.pathname;
  if (p === '/api/state') return { ...stateView(world), simPaused: paused };
  if (p === '/api/boards') return boardsView(world);
  if (p === '/api/trading') return tradingView(world);
  if (p === '/api/lab5') return labView(world, Object.fromEntries(url.searchParams));
  if (p.startsWith('/api/agent/')) return agentView(world, decodeURIComponent(p.slice(11))) || { error: 'No such agent' };
  if (p.startsWith('/api/report/')) return redact(world.store.get().reports.find((r) => r.id === p.slice(12)) || { error: 'No such report' });
  if (p === '/api/risk/combined') {
    const levels = Object.fromEntries(config.trading.desks.map((d) => [d.id, Number(url.searchParams.get(d.id)) || world.store.get().risk.levels[d.id]]));
    return { levels, projection: world.combined(levels) };
  }
  return { error: 'Unknown endpoint' };
}

async function post(p, body) {
  if (p === '/api/switch') return world.setSwitch({ scope: body.scope, id: body.id, level: body.level, actor: 'shaun' });
  if (p === '/api/approval') return world.gateway.decide(body.id, body.decision === 'approve' ? 'approve' : 'reject');
  if (p === '/api/risk') return world.setRisk(body.desk, Number(body.level));
  if (p === '/api/unsuspend') return world.unsuspend(body.agent);
  if (p === '/api/incident/resolve') return world.resolveIncident(body.id);
  if (p === '/api/lab/run') { world.runLab(); return { ok: true }; }
  if (p === '/api/lab5/round') return { ok: world.startRound() };
  if (p === '/api/agent/toggle') return world.toggleAgent(body.agent, body.on === true);
  if (p === '/api/sim') { paused = body.paused === true; if (body.step) await world.sim.tick(); return { ok: true, paused }; }
  return { error: 'Unknown endpoint' };
}

server.listen(PORT, HOST, () => {
  console.log(`\nMoney Bags is running in ${config.mode.toUpperCase()} mode (no live keys or money).`);
  console.log(`Open this link once to log in:  http://${HOST}:${PORT}/?token=${TOKEN}\n`);
});

const shutdown = () => { clearInterval(loop); world.store.flush(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
