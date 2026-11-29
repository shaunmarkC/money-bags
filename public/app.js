// Money Bags dashboard. Plain JS, no build step. Polls /api/state every 2 seconds.
import { createWorld3D, webglAvailable } from './world3d.js';
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The ledger is in USD (APIs bill in USD); everything is shown in rand at the configured rate.
const fmt = (x, dp) => Math.abs(x ?? 0).toLocaleString('en-ZA', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const rate = () => (typeof S !== 'undefined' && S?.currency?.usdzar) || (typeof T !== 'undefined' && T?.currency?.usdzar) || 18;
const money = (x, dp = 0) => `${x < 0 ? '-' : ''}R${fmt((x ?? 0) * rate(), dp)}`;
const R = (x, dp = 0) => `${x < 0 ? '-' : ''}R${fmt(x, dp)}`; // amounts that are already in rand (trading)
const pct = (x, dp = 1) => `${x >= 0 ? '+' : ''}${(+x).toFixed(dp)}%`;
const cls = (x) => (x > 0 ? 'pos' : x < 0 ? 'neg' : '');

let S = null; // latest state
let w3d = null; // the 3D town, when WebGL is available
const use3D = webglAvailable() && !new URLSearchParams(location.search).has('flat');
let T = null; // trading view (fetched on demand)
let tab = 'town';
let drawer = null; // { kind: 'building'|'agent'|'report', id }
const pendingLevels = {};
let hallView = 'command'; // command | next | agents
let wallView = 'floor'; // floor | lab
const labQ = { status: '', agent: '', symbol: '', sort: 'best', page: 0 };
const agentQ = { q: '', building: '', sort: 'building' };

async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { document.body.innerHTML = '<main><div class="card"><h2>Locked</h2><p>Open the login link printed in the terminal where you ran <code>npm start</code>.</p></div></main>'; throw new Error('auth'); }
  return r.json();
}

// ---------------------------------------------------------------- town map
const LAYOUT = {
  'town-hall': { x: 600, y: 140, w: 210, h: 110, color: '#d9a441', roof: '#9c6b1f' },
  'wall-street': { x: 1035, y: 170, w: 150, h: 200, color: '#4f6fae', roof: '#2d4475' },
  brain: { x: 600, y: 410 },
  research: { x: 150, y: 110 }, scripts: { x: 150, y: 245 }, creative: { x: 150, y: 380 }, social: { x: 150, y: 515 },
  email: { x: 400, y: 180 }, ads: { x: 400, y: 325 }, sales: { x: 400, y: 470 },
  analytics: { x: 800, y: 180 }, compliance: { x: 800, y: 325 }, dev: { x: 800, y: 470 },
  rnd: { x: 1050, y: 380 }, cyber: { x: 1050, y: 515, color: '#2f3b4f', roof: '#1a2230' }, finance: { x: 600, y: 590, w: 150, h: 60, color: '#c9a227', roof: '#8a6d12' },
  'ads-studio': { x: 170, y: 750 }, 'digital-kdp': { x: 385, y: 750 }, affiliate: { x: 600, y: 750 }, 'plot-4': { x: 815, y: 750 }, 'plot-5': { x: 1030, y: 750 },
};
const DEPT_COLORS = { finance: '#d4b13f', research: '#5aa7a7', scripts: '#c46b8a', creative: '#e07a5f', social: '#7b6cd9', email: '#5f8fd9', ads: '#e0a33c', sales: '#cf5f5f', analytics: '#4aa3df', compliance: '#8c8c6a', dev: '#7a8a99', rnd: '#3fae7a', cyber: '#2f3b4f', 'wall-street': '#4f6fae', business: '#c9a227', command: '#d9a441' };
const initials = (n) => n.split(/\s|:/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function buildingSvg(b) {
  const L = LAYOUT[b.id];
  if (!L) return '';
  if (b.kind === 'brain') {
    return `<g class="bld" data-open="brain"><circle cx="${L.x}" cy="${L.y}" r="78" fill="#cfe9ff" opacity=".35"/>
      <g class="brainpulse"><circle cx="${L.x}" cy="${L.y}" r="58" fill="#f3b5d0" stroke="#b5527d" stroke-width="4"/>
      <path d="M${L.x - 30} ${L.y - 5} q15 -30 30 0 q15 -30 30 0 M${L.x - 32} ${L.y + 15} q16 18 32 0 q16 18 32 0 M${L.x} ${L.y - 45} v90" stroke="#b5527d" stroke-width="4" fill="none" stroke-linecap="round"/></g>
      <text class="lbl" x="${L.x}" y="${L.y + 82}" text-anchor="middle">The Brain</text><text class="sub" x="${L.x}" y="${L.y + 96}" text-anchor="middle">shared memory + lessons</text></g>`;
  }
  const w = L.w || (b.kind === 'business' || b.kind === 'plot' ? 160 : 140), h = L.h || (b.kind === 'business' || b.kind === 'plot' ? 92 : 74);
  const x = L.x - w / 2, y = L.y - h / 2;
  const color = b.color && b.kind !== 'plot' ? b.color : L.color || DEPT_COLORS[b.id] || '#999';
  const roof = L.roof || shade(color, -0.3);
  const people = b.people || [];
  const working = people.filter((p) => p.status === 'working').length;
  const idle = people.filter((p) => p.status === 'idle').length;
  if (b.kind === 'plot') {
    return `<g class="bld" data-open="${b.id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#a8d98a" stroke="#6e9c52" stroke-width="3" stroke-dasharray="8 6"/>
      <text x="${L.x}" y="${L.y + 4}" text-anchor="middle" font-size="26" fill="#6e9c52">+</text>
      <text class="lbl" x="${L.x}" y="${y + h + 16}" text-anchor="middle">Plot ${b.plot}: empty</text><text class="sub" x="${L.x}" y="${y + h + 30}" text-anchor="middle">${esc(b.tagline.replace('Reserved: ', ''))}</text></g>`;
  }
  const off = b.switch && b.switch !== 'run';
  let windows = '';
  const cols = Math.max(3, Math.floor(w / 28)), rows = Math.max(1, Math.floor((h - 34) / 22));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const lit = (r * cols + c) < working * (b.kind === 'wallstreet' ? 1 : 2);
    windows += `<rect x="${x + 10 + c * ((w - 20) / cols)}" y="${y + 22 + r * 22}" width="${(w - 20) / cols - 6}" height="13" rx="2" fill="${off ? '#555' : lit ? '#ffe9a3' : '#cfe3f2'}" opacity="${off ? 0.6 : 0.95}"/>`;
  }
  const sub = b.kind === 'business' ? `${money(b.today?.revenue || 0, 0)} today (mock)` : b.kind === 'wallstreet' ? 'Equities · FX & Commodities' : b.kind === 'hall' ? 'Mayor + command center' : (b.dept || '');
  return `<g class="bld" data-open="${b.id}">
    <rect x="${x + 6}" y="${y + 8}" width="${w}" height="${h}" rx="8" fill="#000" opacity=".15"/>
    <rect class="body" x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${color}" stroke="${roof}" stroke-width="3"/>
    <rect x="${x}" y="${y}" width="${w}" height="16" rx="8" fill="${roof}"/>
    ${windows}
    <rect x="${L.x - 9}" y="${y + h - 18}" width="18" height="18" rx="2" fill="${roof}"/>
    ${off ? `<text x="${L.x}" y="${L.y + 6}" text-anchor="middle" font-size="16" font-weight="900" fill="#fff" stroke="#b33" stroke-width="4" paint-order="stroke">${esc(b.switch.toUpperCase())}</text>` : ''}
    <text class="lbl" x="${L.x}" y="${y + h + 16}" text-anchor="middle">${esc(b.name)}</text>
    <text class="sub" x="${L.x}" y="${y + h + 30}" text-anchor="middle">${esc(sub)}</text>
    ${people.length ? `<g transform="translate(${x + w - 6},${y - 8})"><rect x="-58" y="-2" width="62" height="18" rx="9" fill="#0f1420" opacity=".85"/><circle cx="-48" cy="7" r="4" fill="#3ecf8e"/><text x="-41" y="11" font-size="11" fill="#fff">${working}</text><circle cx="-22" cy="7" r="4" fill="#f5b942"/><text x="-15" y="11" font-size="11" fill="#fff">${idle}</text></g>` : ''}
    ${idleFigures(b, x, y + h + 36, w)}
  </g>`;
}

function idleFigures(b, x, y, w) {
  // free agents hang about outside on the street: chatting pairs stand together
  const idle = (b.people || []).filter((p) => p.status === 'idle' && p.location !== 'desk').slice(0, 6);
  return idle.map((p, i) => {
    const cx = x + 14 + i * Math.min(22, (w - 20) / 6), cy = y + 6 + (i % 2) * 3;
    return `<g><circle cx="${cx}" cy="${cy + 6}" r="6" fill="${DEPT_COLORS[p.dept] || '#888'}" stroke="#fff" stroke-width="1.5"/>${p.location === 'chat' && i % 2 === 0 ? `<text x="${cx + 5}" y="${cy + 2}" font-size="9">\u{1F4AC}</text>` : p.location === 'coffee' ? `<text x="${cx + 4}" y="${cy - 8}" font-size="10">☕</text>` : ''}</g>`;
  }).join('');
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  r = Math.round(r * (1 + f)); g = Math.round(g * (1 + f)); b = Math.round(b * (1 + f));
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

function renderTown() {
  if (use3D) {
    if (!w3d) {
      $('#view').innerHTML = `<div class="town3d" id="town3d"><div class="hud"><button data-home>Recentre</button><span class="small">Drag to move \u00b7 scroll to zoom \u00b7 right-drag to turn \u00b7 click a room, a person or a glowing screen</span></div></div>
        <div class="legend"><span><i class="dot" style="background:#3ecf8e"></i>working (at their desk)</span><span><i class="dot" style="background:#f5b942"></i>free (breakroom, coffee, chatting)</span><span class="muted">Revenue is mock until keys are added.</span></div>`;
      w3d = createWorld3D($('#town3d'), { colors: DEPT_COLORS, onOpen: (id) => { navStack.length = 0; openDrawer({ kind: 'building', id }); }, onAgent: (id) => { if (drawer) navStack.push(drawer); openDrawer({ kind: 'agent', id }); } });
    }
    window.__w3d = w3d;
    w3d.update(S).catch((e) => console.error(e));
    return;
  }
  const night = S.clock.minute < 7 * 60 || S.clock.minute >= 19 * 60;
  const roads = `<g stroke="#c9c2ad" stroke-width="26" stroke-linecap="round" fill="none">
      <path d="M40 640 H1160"/><path d="M270 60 V640"/><path d="M930 60 V640"/><path d="M270 60 H930"/><path d="M600 60 V640"/><path d="M280 640 V820 M490 640 V820 M710 640 V820 M920 640 V820"/></g>
    <g stroke="#fff" stroke-width="2" stroke-dasharray="10 12" fill="none" opacity=".7"><path d="M40 640 H1160"/><path d="M270 60 V640"/><path d="M930 60 V640"/><path d="M270 60 H930"/><path d="M600 60 V640"/></g>`;
  const trees = [[40, 40], [60, 690], [1160, 60], [1170, 690], [520, 600], [690, 600], [520, 250], [690, 250], [40, 860], [1160, 860], [1170, 300]].map(([x, y]) => `<g><circle cx="${x}" cy="${y}" r="16" fill="#5fa846"/><circle cx="${x - 8}" cy="${y + 6}" r="11" fill="#4e9a39"/></g>`).join('');
  const bld = S.buildings.map(buildingSvg).join('');
  $('#view').innerHTML = `
    <div class="town-wrap">
      <svg class="town" viewBox="0 0 1200 880" role="img" aria-label="Town map">
        <rect width="1200" height="880" fill="${night ? '#3d5a3a' : '#8fcf6a'}"/>
        <rect width="1200" height="880" fill="url(#grassPattern)" opacity=".25"/>
        <defs><pattern id="grassPattern" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M4 20 l3 -6 M14 10 l3 -6" stroke="#5e9d43" stroke-width="2"/></pattern></defs>
        ${roads}${trees}${bld}
        ${night ? '<rect width="1200" height="880" fill="#0b1530" opacity=".35" pointer-events="none"/>' : ''}
      </svg>
      <div class="legend"><span><i class="dot" style="background:#3ecf8e"></i>working</span><span><i class="dot" style="background:#f5b942"></i>free (breakroom, coffee, chatting)</span><span class="muted">Click any building to look inside.</span></div>
    </div>`;
}

// ---------------------------------------------------------------- interiors
function interiorSvg(b) {
  const people = (b.people || []).filter((p) => p.status !== 'home');
  const groups = b.kind === 'wallstreet'
    ? [{ label: 'Head of Wall Street', ppl: b.people.filter((p) => !p.desk) }, ...b.desks.map((d) => ({ label: d.name, ppl: b.people.filter((p) => p.desk === d.id) }))]
    : [{ label: b.kind === 'business' ? 'General manager' : b.dept || b.name, ppl: b.people }];
  const W = 760, deskW = 92, deskH = 70, cols = 5;
  let y = 16, desks = '';
  for (const g of groups) {
    desks += `<text x="16" y="${y + 12}" font-size="12" font-weight="800" fill="#5a4630">${esc(g.label)}</text>`;
    y += 20;
    g.ppl.forEach((p, i) => {
      const dx = 16 + (i % cols) * (deskW + 8), dy = y + Math.floor(i / cols) * (deskH + 12);
      const atDesk = p.status === 'working' || (p.status === 'idle' && p.location === 'desk') || p.manager && p.status !== 'home' && p.location === 'desk';
      desks += `<g class="desk-pc" data-agent="${esc(p.id)}">
        <rect x="${dx}" y="${dy + 22}" width="${deskW}" height="26" rx="4" fill="#a57a4c" stroke="#7a5532"/>
        <rect class="screen" x="${dx + 28}" y="${dy + 4}" width="36" height="22" rx="3" fill="${p.status === 'working' ? '#2bd47f' : '#2a3242'}" stroke="#1b1f29"/>
        ${p.status === 'working' ? `<rect x="${dx + 32}" y="${dy + 9}" width="20" height="2" fill="#0b3"/><rect x="${dx + 32}" y="${dy + 14}" width="26" height="2" fill="#0b3"/><rect x="${dx + 32}" y="${dy + 19}" width="14" height="2" fill="#0b3"/>` : ''}
        <rect x="${dx + 42}" y="${dy + 26}" width="8" height="4" fill="#1b1f29"/>
        ${atDesk ? avatar(p, dx + 46, dy + 58) : `<circle cx="${dx + 46}" cy="${dy + 58}" r="9" fill="none" stroke="#7a5532" stroke-dasharray="3 3"/>`}
        <text x="${dx + deskW / 2}" y="${dy + deskH + 6}" font-size="9.5" text-anchor="middle" fill="#3b2f22">${esc(p.name.length > 18 ? p.name.slice(0, 17) + '…' : p.name)}</text>
      </g>`;
    });
    y += Math.ceil(g.ppl.length / cols) * (deskH + 12) + 6;
  }
  const roomX = 16 + cols * (deskW + 8) + 6, roomW = W - roomX - 12, H = Math.max(y + 10, 330);
  // breakroom furniture + spots
  const spots = { breakroom: [[roomX + 30, 70], [roomX + 55, 70], [roomX + 80, 70], [roomX + 105, 70]], coffee: [[roomX + 40, 165], [roomX + 62, 175]], water: [[roomX + 110, 170]], window: [[roomX + 30, 250], [roomX + 60, 255]], chat: [[roomX + 40, 300], [roomX + 64, 300], [roomX + 100, 300], [roomX + 124, 300]] };
  const used = {};
  const free = people.filter((p) => p.status === 'idle' && p.location !== 'desk');
  const freeSvg = free.map((p) => {
    const list = spots[p.location] || spots.breakroom; const k = used[p.location] = (used[p.location] || 0);
    used[p.location]++;
    const [sx, sy] = list[k % list.length]; const ox = Math.floor(k / list.length) * 8;
    return avatar(p, sx + ox, sy, p.location === 'chat' && k % 2 === 0 ? '\u{1F4AC}' : p.location === 'coffee' ? '☕' : null);
  }).join('');
  const room = `<rect x="${roomX}" y="12" width="${roomW}" height="${H - 24}" rx="10" fill="#efe3c8" stroke="#b79d6d" stroke-width="2"/>
    <text x="${roomX + 12}" y="32" font-size="12" font-weight="800" fill="#5a4630">Breakroom</text>
    <rect x="${roomX + 16}" y="52" width="110" height="34" rx="10" fill="#b5527d"/><rect x="${roomX + 16}" y="46" width="110" height="12" rx="6" fill="#933f64"/>
    <rect x="${roomX + 20}" y="128" width="40" height="26" rx="4" fill="#6b4b2a"/><text x="${roomX + 22}" y="124" font-size="10" fill="#5a4630">coffee</text><text x="${roomX + 28}" y="147" font-size="14">☕</text>
    <rect x="${roomX + 104}" y="128" width="16" height="30" rx="4" fill="#7cc4e8"/><text x="${roomX + 92}" y="124" font-size="10" fill="#5a4630">water</text>
    <rect x="${roomX + 14}" y="212" width="${roomW - 28}" height="18" rx="3" fill="#bfe3f7" stroke="#8db5cc"/><text x="${roomX + 16}" y="208" font-size="10" fill="#5a4630">window</text>
    <text x="${roomX + 16}" y="285" font-size="10" fill="#5a4630">hangout</text>`;
  return `<svg class="interior" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#d9c9a7"/>${desks}${room}${freeSvg}</svg>`;
}

function avatar(p, x, y, emoji) {
  return `<g class="avatar" data-agent="${esc(p.id)}"><circle cx="${x}" cy="${y}" r="10" fill="${DEPT_COLORS[p.dept] || '#888'}" stroke="#fff" stroke-width="2"/><text x="${x}" y="${y + 3.5}" text-anchor="middle">${esc(initials(p.name))}</text>${emoji ? `<text x="${x + 7}" y="${y - 10}" font-size="11">${emoji}</text>` : ''}</g>`;
}

function renderBuildingDrawer(id) {
  const b = S.buildings.find((x) => x.id === id);
  if (!b) return '<p>Not found</p>';
  if (b.kind === 'brain') {
    return `<h2>The Brain</h2><p class="muted">Shared memory every agent reads before it works: house voice, lessons from manager reviews, R&D findings. The Secret Scanner checks every note.</p>
      ${S.brain.map((n) => `<div class="report-line"><span class="pill">${esc(n.kind)}</span> <b>${esc(n.by)}</b> <span class="muted small">${esc(n.at)} · ${esc(n.dept)}</span><div>${esc(n.text)}</div></div>`).join('') || '<p class="muted">Nothing yet. Notes appear as the day runs.</p>'}`;
  }
  if (b.kind === 'plot') return `<h2>Plot ${b.plot}: empty</h2><p>${esc(b.tagline)}</p><p class="muted">Kept free on purpose. When one of the first three businesses proves itself, the next one moves in here and shares the same departments, so no duplicate agents.</p>`;
  const people = b.people || [];
  const home = people.filter((p) => p.status === 'home');
  const header = b.kind === 'business'
    ? `<div class="row spread"><h2>${esc(b.name)}</h2>${switchButtons('business', b.id, b.switch)}</div><p class="muted">${esc(b.tagline)} · niche: ${esc(b.niche)}</p>
       <div class="row"><span>Today <b class="${cls(b.today?.net)}">${money(b.today?.net || 0, 2)}</b> net</span><span>Month <b class="${cls(b.mtd?.net)}">${money(b.mtd?.net || 0, 2)}</b> net</span><span class="badge mock">MOCK REVENUE</span></div>
       <p class="small muted">Departments used: ${b.departments.map(esc).join(', ')}</p>`
    : b.kind === 'wallstreet'
      ? `<h2>Wall Street</h2><div class="grid g2">${b.desks.map((d) => `<div class="card"><div class="row spread"><b>${esc(d.name)}</b>${switchButtons('desk', d.id, d.switch, true)}</div><div class="small muted">${d.markets.join(', ')}</div><div class="row small">Risk level <b>${d.level}</b> · ${d.leaderboardSize} on leaderboard · paper ${d.live ? `<b class="${cls(d.live.equity - (d.live.start || d.equityZar))}">${R(d.live.equity, 2)}</b>` : R(d.equityZar || 0)}</div></div>`).join('')}</div><div class="boardbtns"><button class="board-btn" data-wallview="floor"><b>📈 Trading floor</b><span>Live board, risk slider, paper account in rand</span></button><button class="board-btn" data-wallview="lab"><b>🧬 Evolution lab</b><span>Strategies being tested, tested and dead, with stats and who built each</span></button></div>`
      : b.kind === 'hall'
        ? `<h2>Town Hall</h2><p class="muted">Mayor Jarvis, the Chief of Staff and the Town Planner. Two boards hang in the lobby:</p>
           <div class="boardbtns"><button class="board-btn" data-hallview="next"><b>📋 Next steps board</b><span>What each department needs from you, with progress bars to going live</span></button><button class="board-btn" data-hallview="agents"><b>🧑‍💼 Agent management board</b><span>Every agent in one place: switch on/off, usage, level</span></button></div>`
        : `<h2>${esc(b.name)}</h2><p class="muted">${esc(b.blurb || b.label || '')}</p>`;
  return `${header}
    ${w3d ? '<p class="small muted">The building has opened up floor by floor: desks below, the sky lounge on top. Click a person or a glowing screen to see what they are doing.</p>' : `<h3>Inside <span class="muted small">· click a PC to see what that agent is doing</span></h3>${interiorSvg(b)}`}
    ${home.length ? `<p class="small muted">Gone home: ${home.map((p) => esc(p.name)).join(', ')}</p>` : ''}
    <h3>People</h3><div class="people">${people.map(personCard).join('')}</div>`;
}

const personCard = (p) => `<div class="person" data-agent="${esc(p.id)}"><div class="row spread"><b>${esc(p.name)}</b><span class="st ${esc(p.status)}">${esc(p.status === 'idle' ? 'free' : p.status)}</span></div><div class="small muted">${esc(p.role)}${p.manager ? ' · manager' : ''}</div><div class="small">${esc(p.activity)}</div></div>`;

async function renderAgentDrawer(id) {
  const a = await api(`/api/agent/${encodeURIComponent(id)}`);
  if (a.error) return `<p>${esc(a.error)}</p>`;
  const t = a.task, u = a.usage || {}, g = a.growth || {};
  const color = DEPT_COLORS[a.dept] || '#888';
  const stat = (label, v, sub = '') => `<div class="stat"><span>${esc(label)}</span><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
  const xpNext = (g.level ** 2) * (g.kind === 'research' ? 15 : 12), xpPrev = ((g.level - 1) ** 2) * (g.kind === 'research' ? 15 : 12);
  return `<p><button data-back>&larr; Back</button></p>
  <div class="agent-split">
    <section class="agent-left">
      <div class="big-avatar" style="--c:${color}"><div class="face">${esc(initials(a.name))}</div><div class="lvl">Lv ${g.level || 1}</div>${a.off ? '<div class="offtag">OFF</div>' : ''}</div>
      <h2>${esc(a.name)}</h2>
      <div class="muted">${esc(a.role)}${a.manager ? ' · manager' : ''}</div>
      <div class="row" style="justify-content:center;margin:6px 0"><span class="st ${esc(a.status)}">${esc(a.status === 'idle' ? 'free' : a.status)}</span>${a.id !== 'mayor' ? `<button data-toggleagent="${esc(a.id)}|${a.off ? 'on' : 'off'}" class="${a.off ? 'primary' : ''}">${a.off ? 'Switch on' : 'Switch off'}</button>` : ''}</div>
      <p class="small">${esc(a.job || '')}</p>
      <div class="small muted">Reports to ${esc(a.reportsTo)}<br>Model: ${esc(a.model)} (${esc(u.tier || '')} tier)<br>Tools: ${a.tools.map(esc).join(', ')}</div>
      ${a.suspended ? `<div class="urgent">Suspended by ${esc(a.suspended.by)}: ${esc(a.suspended.why)} <button data-unsuspend="${esc(a.id)}">Reinstate</button></div>` : ''}
      <h3>Growth</h3>
      <div class="bar"><i style="width:${Math.min(100, ((g.xp - xpPrev) / Math.max(1, xpNext - xpPrev)) * 100)}%;background:var(--gold)"></i></div>
      <div class="small muted">${g.xp ?? 0} XP · level ${g.level || 1}${g.learns ? ' · learns between research rounds' : ''}</div>
      ${g.kind === 'research' ? `<div class="stats">${stat('Strategies built', g.built ?? 0)}${stat('Survived gates', g.survived ?? 0)}${stat('Made the board', g.onBoard ?? 0)}${stat(a.id === 'ws-verifier' || a.id === 'ws-quant' ? 'Killed' : 'Died', a.id === 'ws-verifier' || a.id === 'ws-quant' ? g.killed ?? 0 : g.died ?? 0)}</div>
        ${(g.lessons || []).length ? `<h3>What it has learned</h3>${g.lessons.map((l) => `<div class="small lesson">💡 ${esc(l)}</div>`).join('')}` : ''}
        <p><button data-wallview="lab" data-labagent="${esc(a.id)}">See its strategies in the evolution lab</button></p>` : ''}
      <h3>Production</h3>
      <div class="stats">${stat('Tasks done', u.tasks ?? 0, `${u.doneToday ?? 0} today`)}${stat('Compliance', u.passed + u.sentBack ? `${Math.round((u.passed / (u.passed + u.sentBack)) * 100)}%` : '-', `${u.passed ?? 0} passed · ${u.sentBack ?? 0} sent back`)}${stat('Tool calls', u.toolCalls ?? 0, `${u.denied ?? 0} denied`)}</div>
      <h3>Usage</h3>
      <div class="stats">${stat('Model tokens (est.)', fmtK(u.tokens || 0))}${stat('Spend (mock)', money(u.spendUsd || 0, 2))}${stat('Last done', esc(u.lastDone?.replace(/^Day \d+ · /, '') || '-'))}</div>
    </section>
    <section class="agent-right">
      <h3 style="margin-top:0">${t ? `Busy with: ${esc(t.title)}` : esc(a.activity)}</h3>
      ${t ? `<div class="bar"><i style="width:${t.progressPct}%"></i></div><div class="small muted">${t.progressPct}% · ${esc(t.business || t.desk || '')}${t.tainted ? ' · <span class="neg">input tainted by Injection Watch</span>' : ''}</div>
        <ol class="steps">${t.steps.map((s, i) => `<li class="${i < t.stepIdx ? 'done' : i === t.stepIdx ? 'now' : ''}">${esc(s)}</li>`).join('')}</ol>` : ''}
      <div class="monitor"><div class="bezel"><div class="pc tall">${a.screen.length ? a.screen.map((l) => `<div class="line"><span class="at">${esc(l.at.replace(/^Day \d+ · /, ''))}</span>${esc(l.line)}</div>`).join('') : '<div class="line">Screen is asleep.</div>'}</div></div><div class="stand"></div></div>
      ${a.doneToday.length ? `<h3>Done today</h3>${a.doneToday.map((d) => `<div class="report-line"><b>${esc(d.title)}</b><div class="small">${esc(d.result)}</div><span class="pill">${esc(d.status)}</span></div>`).join('')}` : ''}
      <h3>Recent tool calls (through the gateway)</h3>
      <table><tr><th>Tool</th><th>Outcome</th><th>Note</th></tr>${a.toolCalls.map((c) => `<tr><td class="mono">${esc(c.tool)}</td><td><span class="pill ${c.outcome === 'ok' ? 'run' : c.outcome === 'denied' ? 'stopped' : 'paused'}">${esc(c.outcome)}</span></td><td class="small">${esc(c.reason || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">None yet</td></tr>'}</table>
    </section>
  </div>`;
}
const fmtK = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));

function switchButtons(scope, id, cur, desk = false) {
  const lv = desk ? ['run', 'paused', 'stopped', 'killed'] : ['run', 'paused', 'stopped'];
  const label = { run: 'Run', paused: 'Pause', stopped: 'Stop', killed: 'Kill' };
  return `<span class="switches">${lv.map((l) => `<button class="${cur === l ? 'on' : ''} ${l === 'killed' ? 'danger' : ''}" data-switch="${scope}|${esc(id)}|${l}">${label[l]}</button>`).join('')}</span>`;
}

// ---------------------------------------------------------------- town hall (command center)
function subnav(kind, cur, items) {
  return `<div class="subnav">${items.map(([k, label]) => `<button class="${cur === k ? 'on' : ''}" data-${kind}view="${k}">${label}</button>`).join('')}</div>`;
}
const HALL_NAV = [['command', 'Command center'], ['next', '📋 Next steps board'], ['agents', '🧑‍💼 Agent management']];
async function renderHall() {
  if (hallView === 'next') return renderNextSteps();
  if (hallView === 'agents') return renderAgentsBoard();
  const brief = S.reports.find((r) => r.type === 'mayor');
  const biz = S.buildings.filter((b) => b.kind === 'business');
  const ws = S.buildings.find((b) => b.kind === 'wallstreet');
  $('#view').innerHTML = `${subnav('hall', hallView, HALL_NAV)}<div class="grid g2">
    <div class="card"><div class="row spread"><h2>Mayor's daily brief</h2>${brief ? `<button data-report="${brief.id}">Open full brief</button>` : ''}</div>
      ${brief ? `<p class="small muted">${esc(brief.at)} · from Mayor Jarvis${brief.narrative ? ' · <span class="badge live">written by Claude</span>' : ''}</p>${brief.narrative ? `<div class="narrative">${esc(brief.narrative)}</div>` : brief.live === 'thinking' ? '<p class="small muted">The Mayor is writing tonight\'s brief with Claude…</p>' : ''}<p class="${brief.narrative ? 'small muted' : ''}">${esc(brief.summary)}</p>` : '<p class="muted">The first brief arrives at 18:30 on Day 1. Department reports come in at 18:00.</p>'}
      <h3>Urgent</h3>${urgentList()}
    </div>
    <div class="card"><div class="row spread"><h2>Kill switches</h2><span class="row small">Global ${switchButtons('global', 'global', S.switches.global, true)}</span></div>
      <table><tr><th>Business</th><th>Today</th><th>Month</th><th>Switch</th></tr>
      ${biz.map((b) => `<tr><td><b>${esc(b.name)}</b><div class="small muted">${esc(b.niche)}</div></td><td class="${cls(b.today?.net)}">${money(b.today?.net || 0, 2)}</td><td class="${cls(b.mtd?.net)}">${money(b.mtd?.net || 0, 2)}</td><td>${switchButtons('business', b.id, b.switch)}</td></tr>`).join('')}
      ${ws.desks.map((d) => `<tr><td><b>${esc(d.name)}</b><div class="small muted">risk level ${d.level}</div></td><td class="${cls(d.live?.dayPct)}">${d.live ? pct(d.live.dayPct, 2) : '-'}</td><td class="${cls(d.live ? d.live.equity - (d.live.start || d.equityZar) : 0)}">${d.live ? R(d.live.equity - (d.live.start || d.equityZar), 2) : '-'}</td><td>${switchButtons('desk', d.id, d.switch, true)}</td></tr>`).join('')}
      </table><p class="small muted">Pause = no new work. Stop = cancel queued work and withdraw approvals. Kill (desks) = flatten paper positions and stop. Cybersecurity can pause or stop; only you can resume or kill. Revenue is mock until keys are added.</p>
    </div>
    <div class="card"><h2>Approvals waiting for you <span class="pill">${S.approvals.length}</span></h2>
      ${S.approvals.length ? `<table><tr><th>What</th><th>Rule</th><th></th></tr>${S.approvals.map((a) => `<tr><td><b>${esc(a.summary)}</b><div class="small muted">${esc(a.agentName)} · ${esc(a.business || a.desk || '')} · ${esc(a.tool)}${a.amountUsd ? ` · ${money(a.amountUsd, 2)}` : ''}</div></td><td><span class="pill">${esc(a.rule)}</span></td><td class="row"><button class="primary" data-approve="${a.id}">Approve</button><button data-reject="${a.id}">Reject</button></td></tr>`).join('')}</table>` : '<p class="muted">Nothing waiting.</p>'}
      <p class="small muted">In mock mode an approved action is simulated; nothing is posted, sent or spent.</p>
    </div>
    <div class="card"><h2>Spend this month</h2>${spendTable()}</div>
    <div class="card"><h2>Department reports today</h2>${S.reports.filter((r) => r.day === S.clock.day && r.type !== 'mayor').map(reportRow).join('') || '<p class="muted">Reports arrive at 18:00 from every department that worked today.</p>'}</div>
    <div class="card"><h2>Work in progress</h2><table><tr><th>Task</th><th>Who</th><th>Status</th></tr>${S.workOrders.slice(-20).reverse().map((w) => `<tr><td>${esc(w.title)}<div class="small muted">${esc(w.business || w.desk || w.dept)}</div></td><td class="small">${esc(w.assignee || '-')}</td><td><span class="pill">${esc(w.status.replace('_', ' '))}</span></td></tr>`).join('')}</table></div>
  </div>`;
}

function urgentList() {
  const brief = S.reports.find((r) => r.type === 'mayor');
  const items = [];
  if (S.approvals.length) items.push(`${S.approvals.length} approval(s) waiting for you`);
  for (const i of S.incidents.filter((x) => x.status === 'open' && x.severity === 'high')) items.push(`Security: ${i.title}`);
  if (S.bottomBar.suspended) items.push(`${S.bottomBar.suspended} agent(s) suspended by Cybersecurity`);
  if (S.switches.global !== 'run') items.push(`GLOBAL switch is ${S.switches.global}`);
  return items.length ? `<ul class="urgent">${items.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>` : `<div class="ok">Nothing urgent${brief ? '' : ' yet'}.</div>`;
}

function spendTable() {
  const caps = S.spend.caps;
  const rows = Object.entries(caps.byBusiness).map(([k, cap]) => { const v = S.spend.byBusiness?.[k] || 0; return `<tr><td>${esc(k)}</td><td>${money(v, 2)}</td><td>${money(cap)}</td><td><div class="bar"><i style="width:${Math.min(100, (v / cap) * 100)}%;background:${v / cap > 0.8 ? 'var(--red)' : 'var(--green)'}"></i></div></td></tr>`; }).join('');
  return `<table><tr><th>Budget</th><th>Spent</th><th>Cap</th><th></th></tr>${rows}<tr><td><b>Total</b></td><td><b>${money(S.spend.total || 0, 2)}</b></td><td><b>${money(caps.monthlyTotalUsd)}</b></td><td></td></tr></table><p class="small muted">Mock spend: model and tool costs are estimated per call. The gateway blocks any call that would break a cap.</p>`;
}

const reportRow = (r) => `<div class="report-line" data-report="${r.id}" style="cursor:pointer"><div class="row spread"><b>${esc(r.title)}</b><span class="pill">${esc(r.type)}</span></div><div class="small muted">${esc(r.at)} · ${esc(r.from)}${r.fromRole ? `, ${esc(r.fromRole)}` : ''}</div><div class="small">${esc(r.summary)}</div></div>`;

async function renderReportDrawer(id) {
  const r = await api(`/api/report/${id}`);
  if (r.error) return `<p>${esc(r.error)}</p>`;
  if (r.type === 'mayor') {
    const rows = (m) => Object.values(m).map((v) => `<tr><td>${esc(v.name)}</td><td>${money(v.revenue, 2)}</td><td>${money(v.cost, 2)}</td><td class="${cls(v.net)}">${money(v.net, 2)}</td></tr>`).join('');
    return `<h2>${esc(r.title)}</h2><p class="small muted">${esc(r.at)} · Mayor Jarvis to Shaun ${r.mock ? '· <span class="badge mock">MOCK NUMBERS</span>' : ''}${r.narrative ? ` · <span class="badge live">written by Claude (${esc(r.liveModel || '')}, $${(r.liveCostUsd || 0).toFixed(3)})</span>` : ''}</p>${r.narrative ? `<div class="narrative">${esc(r.narrative)}</div>` : ''}<p>${esc(r.summary)}</p>
      <h3>Urgent</h3>${r.urgent.length ? `<ul class="urgent">${r.urgent.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>` : '<div class="ok">Nothing urgent.</div>'}
      <h3>Profit and loss today</h3><table><tr><th>Unit</th><th>In</th><th>Out</th><th>Net</th></tr>${rows(r.money)}</table>
      <h3>Month to date</h3><table><tr><th>Unit</th><th>In</th><th>Out</th><th>Net</th></tr>${rows(r.monthToDate)}</table>
      <h3>Trading (paper)</h3><table><tr><th>Desk</th><th>Risk level</th><th>Today</th><th>Equity</th><th>Drawdown</th><th>Live strategies</th></tr>${r.trading.map((t) => `<tr><td>${esc(t.desk)}</td><td>${t.level}</td><td class="${cls(t.dayPct)}">${pct(t.dayPct, 2)} (${R(t.dayZar ?? 0, 2)})</td><td>${t.equityZar != null ? R(t.equityZar, 2) : '-'}</td><td>${t.drawdownPct}%</td><td>${t.live}</td></tr>`).join('')}</table>
      <h3>Spending</h3><p>${money(r.spend.monthTotal, 2)} of ${money(r.spend.cap)} this month.</p>
      <h3>Progress</h3><table><tr><th>Business</th><th>Done today</th><th>Open</th></tr>${Object.values(r.progress).map((p) => `<tr><td>${esc(p.name)}</td><td>${p.done}</td><td>${p.open}</td></tr>`).join('')}</table>
      ${r.projects ? `<p class="small">Projects: <b>${r.projects.open}</b> open, <b>${r.projects.shippedToday}</b> shipped today. Experiments from R&D: <b>${r.experiments.testing}</b> running, <b>${r.experiments.adoptedToday}</b> kept and <b>${r.experiments.droppedToday}</b> dropped today, ${r.experiments.waiting} ideas waiting.</p>` : ''}
      ${r.goLive ? `<p class="small">Go-live gates for the R10k account: ${r.goLive.map((g) => `${esc(g.desk)} <b>${g.passed}/${g.total}</b>`).join(', ')}. No real money until all pass and you approve.</p>` : ''}
      <p class="small muted">Business money is tracked in USD (what the platforms pay) and shown in rand at R${r.usdzar || 18}/$ (an assumption).</p>
      <h3>Reports received</h3>${r.reports.map((x) => `<div class="report-line" data-report="${x.id}" style="cursor:pointer"><b>${esc(x.title)}</b> <span class="small muted">${esc(x.from)}</span><div class="small">${esc(x.summary)}</div></div>`).join('')}`;
  }
  return `<h2>${esc(r.title)}</h2><p class="small muted">${esc(r.at)} · ${esc(r.from)} (${esc(r.fromRole)}) to ${esc(r.to)}</p><p>${esc(r.summary)}</p>
    ${r.lines.map((l) => `<div class="report-line"><b>${esc(l.agent)}</b>: ${esc(l.task)} ${l.business ? `<span class="small muted">· ${esc(l.business)}</span>` : ''}<div class="small">${esc(l.result)}</div>${l.status ? `<span class="pill">${esc(l.status.replace('_', ' '))}</span>` : ''}</div>`).join('')}`;
}


// ---------------------------------------------------------------- Town Hall boards
let B = null; // boards view
/** Step 1 of going live: which agent jobs think with real Claude calls, and what they cost today. */
function brainsCard(b) {
  if (!b) return '';
  const head = b.keyConnected
    ? `<b class="ok">Claude key connected.</b> Real spend today <b>$${b.spentTodayUsd.toFixed(2)}</b> of the $${b.dailyCapUsd} daily cap.`
    : '<b>Waiting for your Claude key.</b> Until then every agent stays scripted (mock) and nothing is spent.';
  return `<div class="brains"><div class="row spread"><b>🧠 Real Claude brains (step 1)</b><span class="small muted">${b.listed ? 'switched on in config' : 'switched off in config'}</span></div>
    <div class="small">${head}</div>
    <table class="small"><tr><th>Job</th><th>Model</th><th>Today</th><th>Cost today</th><th>Status</th></tr>${b.jobs.map((j) => `<tr><td>${esc({ rnd: 'R&D research (web search)', mayor: "Mayor's evening brief" }[j.id] || j.id)}</td><td>${esc(j.model)}</td><td>${j.usedToday}/${j.perDay}${j.failedToday ? ` <span class="neg">(${j.failedToday} failed)</span>` : ''}</td><td>$${j.costTodayUsd.toFixed(3)}</td><td>${j.live ? '<span class="badge live">live</span>' : '<span class="badge mock">mock</span>'}</td></tr>`).join('')}</table>
    <div class="small muted">Everything else (managers, workers, posting, ads, trading orders) stays mock until you say go.</div></div>`;
}

async function renderNextSteps() {
  B = await api('/api/boards');
  const RM = B.roadmap;
  const owner = { shaun: '👤 You', claude: '🤖 Claude', auto: '⏳ Automatic' };
  const todo = RM.areas.flatMap((a) => a.forShaun.map((x) => ({ ...x, area: a.name, parked: a.parked })));
  $('#view').innerHTML = `${subnav('hall', hallView, HALL_NAV)}
    <div class="card"><div class="row spread"><h2>Next steps board</h2><span class="small muted">How close each part of the town is to running for real</span></div>
      <div class="bigbar"><i style="width:${RM.overall}%"></i><span>${RM.overall}% of the way to operational (parked desk not counted)</span></div>
      ${brainsCard(B.brains)}
      <h3>Your to-do list <span class="pill">${todo.filter((x) => !x.parked).length}</span></h3>
      ${todo.filter((x) => !x.parked).map((x) => `<div class="todo"><b>⬜ ${esc(x.label)}</b> <span class="small muted">· ${esc(x.area)}</span>${x.how ? `<div class="small">${esc(x.how)}</div>` : ''}${x.why ? `<div class="small muted">${esc(x.why)}</div>` : ''}</div>`).join('')}
    </div>
    <div class="grid g2" style="margin-top:14px">${RM.areas.map((a) => `<div class="card ${a.focus ? 'focus' : ''} ${a.parked ? 'parked' : ''}">
      <div class="row spread"><h2>${esc(a.name)}</h2><b>${a.progressPct}%</b></div>
      <div class="bar"><i style="width:${a.progressPct}%;background:${a.progressPct >= 80 ? 'var(--green)' : a.progressPct >= 40 ? 'var(--amber)' : 'var(--pink)'}"></i></div>
      ${a.nextForShaun ? `<div class="small" style="margin:6px 0">Next from you: <b>${esc(a.nextForShaun)}</b></div>` : '<div class="small ok" style="margin:6px 0">Nothing needed from you right now.</div>'}
      ${a.steps.map((x) => `<div class="step ${x.done ? 'done' : ''}"><span>${x.done ? '✅' : x.progress ? '◐' : '⬜'}</span><div><div>${esc(x.label)} <span class="tag">${owner[x.owner]}</span></div>${x.detail ? `<div class="small muted">${esc(x.detail)}</div>` : ''}${!x.done && x.progress ? `<div class="bar thin"><i style="width:${Math.round(x.progress * 100)}%"></i></div>` : ''}</div></div>`).join('')}
    </div>`).join('')}</div>
    <p class="small muted">Progress comes from the live state: keys in the vault, paper days and trades, the live strategy board. Keys go in as environment variables (MB_KEY_...) or secrets.local.json, never in chat.</p>`;
}

async function renderAgentsBoard() {
  B = await api('/api/boards');
  const T0 = B.totals;
  const blds = [...new Set(B.agents.map((a) => a.building))];
  let list = B.agents.filter((a) => (!agentQ.building || a.building === agentQ.building) && (!agentQ.q || `${a.name} ${a.role} ${a.dept}`.toLowerCase().includes(agentQ.q.toLowerCase())));
  const sorts = { building: (a, b) => a.building.localeCompare(b.building) || (b.manager - a.manager), tasks: (a, b) => b.usage.tasks - a.usage.tasks, tokens: (a, b) => b.usage.tokens - a.usage.tokens, level: (a, b) => b.growth.level - a.growth.level || b.growth.xp - a.growth.xp, off: (a, b) => b.off - a.off };
  list.sort(sorts[agentQ.sort] || sorts.building);
  $('#view').innerHTML = `${subnav('hall', hallView, HALL_NAV)}
    <div class="card"><div class="row spread"><h2>Agent management</h2><span class="small muted">Switch any agent off and its work goes back in the queue for a teammate</span></div>
      <div class="kpis"><div><span>Agents on</span><b>${T0.on}/${T0.count}</b></div><div><span>Working now</span><b>${T0.working}</b></div><div><span>Tasks done</span><b>${T0.tasks}</b></div><div><span>Tool calls</span><b>${T0.toolCalls}</b></div><div><span>Model tokens (est.)</span><b>${fmtK(T0.tokens)}</b></div><div><span>Spend (mock)</span><b>${money(T0.spendUsd, 2)}</b></div><div><span>Suspended</span><b class="${T0.suspended ? 'neg' : ''}">${T0.suspended}</b></div></div>
      <div class="row filters"><input id="agentSearch" placeholder="Search name or role" value="${esc(agentQ.q)}"><select id="agentBld"><option value="">All buildings</option>${blds.map((b) => `<option ${agentQ.building === b ? 'selected' : ''} value="${esc(b)}">${esc(b)}</option>`).join('')}</select><select id="agentSort">${Object.keys(sorts).map((k) => `<option ${agentQ.sort === k ? 'selected' : ''} value="${k}">Sort: ${k}</option>`).join('')}</select><span class="small muted">${list.length} shown</span></div>
      <table class="agents"><tr><th></th><th>Agent</th><th>Where</th><th>Model</th><th>Now</th><th>Tasks</th><th>Compliance</th><th>Tool calls</th><th>Tokens</th><th>Level</th><th>On/off</th></tr>
      ${list.map((a) => `<tr class="${a.off ? 'off' : ''}"><td><span class="mini-av" style="background:${DEPT_COLORS[a.dept] || '#888'}">${esc(initials(a.name))}</span></td><td><a href="#" data-agent="${esc(a.id)}"><b>${esc(a.name)}</b></a><div class="small muted">${esc(a.role)}${a.manager ? ' · manager' : ''}</div></td><td class="small">${esc(a.building)}</td><td class="small">${esc(a.usage.tier)}</td><td class="small">${a.suspended ? '<span class="pill stopped">suspended</span>' : `<span class="st ${esc(a.status)}">${esc(a.status === 'idle' ? 'free' : a.status)}</span>`}</td><td>${a.usage.tasks}</td><td class="small">${a.usage.passed + a.usage.sentBack ? `${Math.round((a.usage.passed / (a.usage.passed + a.usage.sentBack)) * 100)}%` : '-'}</td><td>${a.usage.toolCalls}${a.usage.denied ? ` <span class="small neg">(${a.usage.denied} denied)</span>` : ''}</td><td>${fmtK(a.usage.tokens)}</td><td>Lv ${a.growth.level}${a.growth.learns ? ' 🧠' : ''}</td><td>${a.id === 'mayor' ? '<span class="small muted">always on</span>' : `<label class="toggle"><input type="checkbox" data-agenttoggle="${esc(a.id)}" ${a.off ? '' : 'checked'}><i></i></label>`}</td></tr>`).join('')}
      </table>
      <p class="small muted">Tokens are estimated from task hours until the Claude API key is in. 🧠 = learns between research rounds (the quant pod). Everyone else levels up from finished work and compliance results.</p>
    </div>`;
}

// ---------------------------------------------------------------- evolution lab
const WALL_NAV = [['floor', '📈 Trading floor'], ['lab', '🧬 Evolution lab']];
const STATUS_LABEL = { testing: 'testing now', survivor: 'survived evolution', died: 'died', board: 'live board', benched: 'benched' };
const AG = { 'ws-designer': 'Designer', 'ws-mutator': 'Mutator', 'ws-tuner': 'Tuner', 'ws-verifier': 'Verifier', 'ws-quant': 'Quant', 'ws-scout': 'Scout' };
async function renderLab() {
  const q = new URLSearchParams(Object.fromEntries(Object.entries(labQ).filter(([, v]) => v !== '' && v != null))).toString();
  const L = await api(`/api/lab5?${q}`);
  const lv = L.live || {};
  const next = lv.nextAt ? Math.max(0, Math.round((lv.nextAt - Date.now()) / 60000)) : null;
  const statRow = (m) => (m ? `${m.trades} trades · ${(m.winRate * 100).toFixed(0)}% wins · ${m.expR >= 0 ? '+' : ''}${m.expR}R avg · PF ${m.pf} · <b class="${cls(m.rPerYear)}">${m.rPerYear >= 0 ? '+' : ''}${m.rPerYear}R/yr</b>` : '-');
  const gcard = (g) => `<div class="genome ${esc(g.status)}"><div class="row spread"><b>${esc(g.name)}</b><span><span class="pill">${esc(g.symbol)}</span> <span class="pill st-${esc(g.status)}">${esc(STATUS_LABEL[g.status] || g.status)}</span></span></div>
    <div class="small muted">Round ${g.round} · gen ${g.generation} · built by <b>${esc(AG[g.builtBy] || g.builtBy)}</b> · ${esc(g.change || '')}</div>
    <div class="small">${esc(g.describe)}</div>
    <div class="small">In-sample: ${statRow(g.is)}</div>${g.oos ? `<div class="small">Out-of-sample: ${statRow(g.oos)}</div>` : ''}${g.holdout ? `<div class="small">Hold-out: ${statRow(g.holdout)}</div>` : ''}
    ${g.status === 'died' ? `<div class="small neg">☠ Killed by ${esc(AG[g.killedBy] || g.killedBy)}: ${esc(g.cause)}</div>` : g.cause ? `<div class="small muted">${esc(g.cause)}</div>` : ''}</div>`;
  $('#view').innerHTML = `${subnav('wall', wallView, WALL_NAV)}
  <div class="card"><div class="row spread"><h2>🧬 Evolution lab · Forex & Gold (5-minute)</h2><span class="row">${lv.running ? `<span class="pill run">round ${lv.round} running · ${esc(lv.phase)}${lv.snap ? ` · ${lv.snap.tested} variants tested` : ''}</span>` : `<span class="pill">idle${next != null ? ` · next round in ~${next} min` : ''}</span><button data-labround>Start a round now</button>`}<button data-labrefresh>Refresh</button></span></div>
    <p class="small muted">Each round: seed rule cards → evolve over generations on ${esc(L.splits.start)} to ${esc(L.splits.oos)} → 5 gates on ${esc(L.splits.oos)} to ${esc(L.splits.holdout)} (data evolution never saw) → hold-out from ${esc(L.splits.holdout)}, run once. Gates: ${Object.values(L.gates).map(esc).join(', ')}. ${L.round} round(s) so far, ${L.total} strategies recorded.</p>
    <div class="kpis">${['testing', 'survivor', 'board', 'benched', 'died'].map((k) => `<div class="clickable ${labQ.status === k ? 'sel' : ''}" data-labstatus="${k}"><span>${STATUS_LABEL[k]}</span><b>${L.counts[k] || 0}</b></div>`).join('')}<div class="clickable ${!labQ.status ? 'sel' : ''}" data-labstatus=""><span>all</span><b>${L.total}</b></div></div>
  </div>
  ${lv.running && lv.snap?.testing?.length ? `<div class="card" style="margin-top:14px"><h2>Being tested right now <span class="small muted">${esc(lv.snap.family || '')}</span></h2><div class="genomes">${lv.snap.testing.slice(0, 8).map(gcard).join('')}</div></div>` : ''}
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>Live board (paper)</h2>${L.liveBoard.length ? L.liveBoard.map(gcard).join('') : '<p class="muted">Empty: nothing has survived costs, the gates and the hold-out yet. The desk stays flat in cash and research keeps going.</p>'}</div>
    <div class="card"><h2>The pod: who builds, who kills, what they learned</h2>${L.pod.map((p) => `<div class="pod-row" data-labagent="${esc(p.id)}"><span class="mini-av" style="background:#4f6fae">${esc(initials(p.name))}</span><div><b>${esc(p.name)}</b> <span class="small muted">${esc(p.does)} · Lv ${p.level || 1} · ${p.xp || 0} XP</span><div class="small">built ${p.built || 0} · survived ${p.survived || 0} · board ${p.board || 0} · ${p.id === 'ws-verifier' || p.id === 'ws-quant' ? `killed ${p.killed || 0}` : `died ${p.died || 0}`}</div>${(p.lessons || []).slice(0, 2).map((l) => `<div class="small lesson">💡 ${esc(l)}</div>`).join('')}</div></div>`).join('')}</div>
  </div>
  <div class="card" style="margin-top:14px"><div class="row spread"><h2>Every strategy tested <span class="small muted">${L.filtered} match</span></h2>
    <span class="row filters"><select id="labAgent"><option value="">Any agent</option>${Object.entries(AG).map(([k, v]) => `<option ${labQ.agent === k ? 'selected' : ''} value="${k}">${v}</option>`).join('')}</select><select id="labSymbol"><option value="">Any market</option>${['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'].map((m) => `<option ${labQ.symbol === m ? 'selected' : ''}>${m}</option>`).join('')}</select><select id="labSort"><option value="best" ${labQ.sort === 'best' ? 'selected' : ''}>Best first</option><option value="new" ${labQ.sort === 'new' ? 'selected' : ''}>Newest first</option></select></span></div>
    <div class="genomes">${L.genomes.map(gcard).join('') || '<p class="muted">Nothing matches.</p>'}</div>
    <div class="row" style="margin-top:8px">${L.page > 0 ? '<button data-labpage="-1">← Prev</button>' : ''}<span class="small muted">Page ${L.page + 1} of ${Math.max(1, L.pages)}</span>${L.page + 1 < L.pages ? '<button data-labpage="1">Next →</button>' : ''}</div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>☠ Graveyard <span class="small muted">died at the gates or the hold-out</span></h2>${L.graveyard.slice(0, 12).map(gcard).join('') || '<p class="muted">Empty.</p>'}</div>
    <div class="card"><h2>Card and market families</h2><table><tr><th>Family</th><th>Rounds</th><th>Survivors</th><th>Best OOS</th></tr>${L.families.slice(0, 48).map((f) => `<tr><td class="small">${esc(f.strategy)} <span class="pill">${esc(f.symbol)}</span></td><td>${f.rounds}</td><td>${f.survivors}</td><td class="${cls(f.bestOosR)}">${f.bestOosR != null ? `${f.bestOosR}R/yr` : '-'}</td></tr>`).join('')}</table>
      <h3>Round history</h3><table><tr><th>Round</th><th>Tested</th><th>Passed</th><th>Live board</th></tr>${[...L.history].reverse().map((h) => `<tr><td>${h.round}</td><td>${h.tested}</td><td>${h.passed}</td><td>${h.live}</td></tr>`).join('')}</table></div>
  </div>`;
}

// ---------------------------------------------------------------- wall street
async function renderWall() {
  if (wallView === 'lab') return renderLab();
  if (!T) T = await api('/api/trading');
  const acc = T.account;
  const combinedLevels = Object.fromEntries(T.desks.map((d) => [d.id, pendingLevels[d.id] ?? d.level]));
  const fx = T.desks.find((d) => d.kind === 'scalp');
  const br = T.broker;
  $('#view').innerHTML = `${subnav('wall', wallView, WALL_NAV)}
    <div class="card" style="margin-bottom:14px"><div class="row spread"><h2>Wall Street: one real ${R(acc.startingEquity)} account, paper traded first</h2><div class="row"><button data-labrun>Re-run research</button></div></div>
      <p class="small"><b>Focus: Forex & Gold, 5-minute, high risk.</b> All ${R(fx?.equityZar || acc.startingEquity)} goes to this desk. Every trade has a hard stop loss and take profit, is sized so a stop-out loses the risk level's % of the account, and is rounded down to 0.01 lots. Backtests charge the real spread of every 5-minute bar, commission and slippage. Equities are parked: still tested on paper, no money. Nothing touches real money until every go-live gate passes and you approve.</p>
      <p class="small muted">High risk, honestly: on 5-minute bars costs eat most edges, which is why most strategies die in the lab. Projections resample only data evolution never fitted on. History is not a promise.</p>
      ${br ? `<div class="broker"><b>Broker pick: ${esc(br.pick)}</b><ul class="small">${br.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul><div class="small">Backup: ${esc(br.backup)}</div><div class="small muted">${esc(br.checkFirst)} Key name when you're ready: <code>${esc(br.keyName)}</code>.</div></div>` : ''}</div>
    ${fx ? deskCard5(fx) : ''}
    <div class="grid g2" style="margin-top:14px">${T.desks.filter((d) => d.kind !== 'scalp').map(deskCard).join('')}</div>

    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Go-live gates</h2><p class="small muted">Paper must pass all of these before the first real rand goes in. Changing a desk's risk level restarts its paper track record.</p>${T.goLive.map((g) => `<h3>${esc(g.short)} <span class="pill ${g.ready ? 'run' : 'paused'}">${g.passed}/${g.total}</span></h3>${g.items.map((i) => `<div class="small">${i.ok ? '✅' : '⬜'} ${esc(i.label)} <span class="muted">· ${esc(i.detail)}</span></div>`).join('')}`).join('')}</div>
      <div class="card"><h2>Prop firm plan (later)</h2>${T.propFirm.phases.map((p) => `<div class="report-line"><b>${esc(p.phase)} · ${esc(p.when)}</b><div class="small">${esc(p.what)}</div></div>`).join('')}<p class="small">Paper and live already track prop rules: daily loss ${T.propFirm.rules.dailyLossPct}%, max drawdown ${T.propFirm.rules.maxDrawdownPct}%, no single day over ${T.propFirm.rules.consistencyMaxDayShare * 100}% of profit.</p><p class="small muted">${esc(T.propFirm.note)}</p></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Who does what</h2><h3>Quant pod (shared; Forex & Gold first)</h3>${T.pod.map(([r, j]) => `<div class="small"><b>${esc(r)}</b>: ${esc(j)}</div>`).join('')}<h3>On each desk</h3>${T.roles.map(([r, j]) => `<div class="small"><b>${esc(r)}</b>: ${esc(j)}</div>`).join('')}</div>
    </div>`;
}

function deskCard5(d) {
  const lvl = pendingLevels[d.id] ?? d.level;
  const c = d.costs, L = d.limits, P = d.paper;
  const sm = (m) => (m ? `${m.trades} · ${(m.winRate * 100).toFixed(0)}% · ${m.rPerYear >= 0 ? '+' : ''}${m.rPerYear}R/yr` : '-');
  return `<div class="card focus" style="border-top:4px solid ${d.color}">
    <div class="row spread"><h2>${esc(d.name)} · ${R(d.equityZar)}</h2>${switchButtons('desk', d.id, d.switch, true)}</div>
    <div class="small muted">${d.markets.join(', ')} · 5-minute bars ${esc(d.splits.start)} to ${esc(d.meta.dataTo || '')} · research round ${d.meta.round || 0}${T.lab5?.running ? ' (next one running now)' : ''} · hold-out from ${esc(d.meta.holdoutStart)}</div>
    <div class="small" style="margin-top:4px"><b>Costs:</b> ${esc(c.note)}</div>
    <div class="small"><b>Safety rails:</b> ${esc(L.note)}</div>
    <h3>Risk per trade</h3>${riskBlock(d, lvl)}
    <h3>Live board <span class="muted small">${d.leaderboard.length} of ${T.paperRules.maxStrategies} slots · ${d.passedCount} of ${d.candidateCount} finalists passed this round · ${d.meta.variantsTested} variants tested · <a href="#" data-wallview="lab">open the evolution lab</a></span></h3>
    <table><tr><th>#</th><th>Strategy</th><th>Built by</th><th>Out-of-sample</th><th>Hold-out</th></tr>
      ${d.leaderboard.map((x) => `<tr><td>${x.rank}</td><td><b>${esc(x.name)}</b> <span class="pill">${esc(x.symbol)}</span><div class="small muted">${esc(x.describe)}</div></td><td class="small">${esc(AG[x.builtBy] || x.builtBy)}<div class="muted">round ${x.round}</div></td><td class="small">${sm(x.oos)}</td><td class="small ${cls(x.holdout?.sumR)}">${sm(x.holdout)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing has survived 5-minute costs, the gates and the hold-out yet, so the desk sits flat in cash. The pod keeps researching every round.</td></tr>'}
    </table>
    <h3>Paper account (hold-out replay at level ${d.level}, ${P.riskPct}% per trade) <span class="small ${cls(P.returnPct)}">${R(P.startingEquity)} → ${R(P.equity, 2)} · ${pct(P.returnPct, 2)} · ${P.tradesCount} trades · ${(P.winRate * 100).toFixed(0)}% wins · max drawdown ${P.maxDrawdownPct}%${P.killedOn ? ` · <b class="neg">kill switch hit ${esc(P.killedOn)}</b>` : ''}</span></h3>
    ${equityChart(P.curve, d.color)}
    <div class="small muted">${P.untradableTrades ? `${P.untradableTrades} signals skipped because even 0.01 lot would risk far more than the target on R10k. ` : ''}${P.skippedDailyLimit ? `${P.skippedDailyLimit} skipped by the daily loss limit. ` : ''}${P.skippedMaxOpen ? `${P.skippedMaxOpen} skipped (3 trades already open).` : ''}</div>
    ${d.live ? `<p class="small">Town replay: day ${d.live.history?.length || 0}, equity <b>${R(d.live.equity, 2)}</b>, drawdown ${d.live.drawdownPct.toFixed(2)}%</p>` : ''}
    ${P.fills?.length ? `<details><summary class="small">Recent paper fills (${P.fills.length})</summary><table><tr><th>When (UTC)</th><th>Trade</th><th>Lots</th><th>SL / TP</th><th>Result</th></tr>${P.fills.slice(0, 25).map((f) => `<tr><td class="small">${esc(f.time)}→${esc(f.exitTime)}</td><td class="small">${esc(f.side)} ${esc(f.symbol)}<div class="muted">${esc(f.name)}</div></td><td>${f.lots}</td><td class="small">${f.stop.toFixed(f.symbol === 'XAUUSD' ? 2 : f.symbol === 'USDJPY' ? 3 : 5)} / ${f.tp.toFixed(f.symbol === 'XAUUSD' ? 2 : f.symbol === 'USDJPY' ? 3 : 5)}</td><td class="small ${cls(f.pnlZar)}">${R(f.pnlZar, 2)} (${f.R}R)<div class="muted">${esc(f.reason)}</div></td></tr>`).join('')}</table></details>` : ''}
    <details><summary class="small">Research log (last round)</summary>${d.log.map((l) => `<div class="small"><b>${esc(l.role)}</b>: ${esc(l.msg)}</div>`).join('')}</details>
    <p class="small muted">${esc(d.liveRoute)}</p>
  </div>`;
}

function deskCard(d) {
  if (d.parked) return `<div class="card parked" style="border-top:4px solid ${d.color}"><div class="row spread"><h2>${esc(d.name)}</h2>${switchButtons('desk', d.id, d.switch, true)}</div><p class="small">${esc(d.parkedNote || '')}</p><p class="small muted">${d.leaderboard.length} strategies on its paper board · ${d.meta.variantsTested} variants tested · virtual R${d.equityZar} test balance, not part of your account.</p><details><summary class="small">Its board</summary>${d.leaderboard.map((c) => `<div class="small">${c.rank}. ${esc(c.name)} on ${esc(c.symbol)}: OOS win ${(c.oos.winRate * 100).toFixed(0)}%${c.promotable ? '' : ' (benched)'}</div>`).join('')}</details></div>`;
  const lvl = pendingLevels[d.id] ?? d.level;
  const c = d.costs;
  return `<div class="card" style="border-top:4px solid ${d.color}">
    <div class="row spread"><h2>${esc(d.name)} · ${R(d.equityZar)}</h2>${switchButtons('desk', d.id, d.switch, true)}</div>
    <div class="small muted">${d.markets.join(', ')} · data ${esc(Object.values(d.meta.datasets)[0].from)} to ${esc(Object.values(d.meta.datasets)[0].to)} · hold-out from ${esc(d.meta.holdoutStart)}</div>
    <div class="small" style="margin-top:4px"><b>Instrument:</b> ${esc(d.instrument || '')}. Broker minimum ${R(d.minPositionZar)}, size step ${R(d.sizeStepZar)}. Costs ${(c.slippagePct * 1e4).toFixed(1)}bp a side + ${(c.financingPctPerDay * 365 * 100).toFixed(1)}% a year overnight financing${c.minFeeZar ? ` + ${R(c.minFeeZar)} a trade` : ''} (estimates).</div>
    <h3>Risk level</h3>${riskBlock(d, lvl)}
    <h3>Leaderboard <span class="muted small">${d.leaderboard.length} of ${T.paperRules.maxStrategies} slots · ${d.passedCount} of ${d.candidateCount} finalists passed all 5 gates after costs · ${d.meta.variantsTested} variants tested</span></h3>
    <table><tr><th>#</th><th>Strategy</th><th>Win rate (OOS)</th><th>Profit factor</th><th>Hold-out</th><th>Live?</th></tr>
      ${d.leaderboard.map((c) => `<tr><td>${c.rank}</td><td><b>${esc(c.name)}</b> <span class="pill">${esc(c.symbol)}</span><div class="small muted">${esc(c.describe)}</div></td><td>${(c.oos.winRate * 100).toFixed(1)}% <span class="small muted">(${c.oos.trades})</span></td><td>${c.oos.profitFactor?.toFixed(2)}</td><td class="${cls(c.holdout?.avgRet)}">${c.holdout ? `${(c.holdout.winRate * 100).toFixed(0)}% wins, ${pct(c.holdout.avgRet * 100, 2)} avg` : '-'}</td><td>${c.promotable ? '<span class="pill run">paper</span>' : '<span class="pill stopped">benched</span>'}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No strategy passed every gate after costs. This desk stays flat in cash.</td></tr>'}
    </table>
    <p class="small muted">With a small account fewer, stronger strategies beat many tiny positions, so the board holds ${T.paperRules.maxStrategies}. Benched = passed research but lost money on the hold-out.</p>
    <h3>Paper account (hold-out replay at level ${d.level}) <span class="small ${cls(d.paper.returnPct)}">${R(d.paper.startingEquity)} → ${R(d.paper.equity, 2)} · ${pct(d.paper.returnPct, 2)} · ${d.paper.tradesCount} trades · max drawdown ${d.paper.maxDrawdownPct}%</span></h3>
    ${equityChart(d.paper.curve, d.color)}
    ${d.live ? `<p class="small">Town replay: day ${d.live.history?.length || 0}, equity <b>${R(d.live.equity, 2)}</b>, drawdown ${d.live.drawdownPct.toFixed(2)}%</p>` : ''}
    <details><summary class="small">Desk log</summary>${d.log.map((l) => `<div class="small"><b>${esc(l.role)}</b>: ${esc(l.msg)}</div>`).join('')}</details>
    <details><summary class="small">Finalists that failed a gate</summary><table>${d.candidates.filter((c) => !c.passed).slice(0, 15).map((c) => `<tr><td class="small">${esc(c.name)} <span class="pill">${esc(c.symbol)}</span></td><td class="small muted">failed: ${Object.entries(c.gates).filter(([, v]) => !v).map(([k]) => k).join(', ')}</td></tr>`).join('')}</table></details>
    <p class="small muted">${esc(d.liveRoute)}</p>
  </div>`;
}

function riskBlock(d, lvl) {
  const P = d.projections;
  return `<div class="risk">
    <input type="range" min="1" max="${P.length}" step="1" value="${lvl}" data-risk="${d.id}" aria-label="Risk level for ${esc(d.name)}">
    <div class="ticks">${P.map((p) => `<span>${p.level}</span>`).join('')}</div>
    <div class="riskInfo">${riskInfo(d, lvl)}</div>
  </div>`;
}

function riskInfo5(d, lvl) {
  const P = d.projections, cur = P.find((p) => p.level === lvl), sz = d.sizing.find((x) => x.level === lvl);
  const live = d.leaderboard.length;
  const head = `<div class="row spread" style="margin-top:6px"><b>Level ${cur.level}: ${esc(cur.label)} · ${cur.riskPct}% per trade (${R(cur.targetZar)} at risk)</b><span class="small muted">${lvl === d.level ? 'current' : ''}</span></div>`;
  const sizes = sz?.per?.filter((x) => !x.none).map((x) => `${esc(x.symbol)}: ${x.tradable ? `${x.lots} lots on a ${x.stopPips}-pip stop = ${R(x.riskZar)}${x.note ? ` (${esc(x.note)})` : ''}` : `<span class="neg">can't trade: ${esc(x.note || '')}</span>`}`).join('<br>') || '';
  if (!live) return `${head}<div class="warn">No strategy on the live board yet, so the desk is flat at every level. Each level would risk ${R(cur.targetZar)} per trade once one survives.</div>${pickBack(d, lvl)}`;
  const vals = P.filter((p) => p.good != null);
  const max = Math.max(...vals.map((p) => p.good)), min = Math.min(...vals.map((p) => p.bad));
  const yv = (v) => 10 + ((max - v) / (max - min || 1)) * 110;
  const fan = P.map((p, i) => { const x = 20 + i * 42; if (p.good == null) return ''; return `<g><rect class="${p.level === lvl ? 'sel' : ''}" x="${x}" y="${yv(p.good)}" width="22" height="${Math.max(2, yv(p.bad) - yv(p.good))}" rx="4" fill="${p.chanceKillSwitchPct > 15 ? '#ef5d5d' : p.chanceKillSwitchPct > 2 ? '#f5b942' : '#3ecf8e'}" opacity="${p.level === lvl ? 1 : 0.55}"/><rect x="${x - 2}" y="${yv(p.typical) - 1.5}" width="26" height="3" fill="#fff"/><text x="${x + 11}" y="138" font-size="10" fill="#8d99b3" text-anchor="middle">${p.level}</text></g>`; }).join('');
  return `${head}
    <div class="proj"><div><span class="small muted">Bad year (1 in 20)</span><b class="${cls(cur.bad)}">${R(cur.bad)}</b></div><div><span class="small muted">Typical year</span><b class="${cls(cur.typical)}">${R(cur.typical)}</b><span class="small muted">${pct(cur.typicalPct)} of ${R(cur.equity)}</span></div><div><span class="small muted">Good year (1 in 20)</span><b class="${cls(cur.good)}">${R(cur.good)}</b></div></div>
    <div class="row small" style="margin-top:8px"><span>Losing year <b>${cur.chanceOfLosingYearPct}%</b></span><span>Typical worst dip <b>${cur.typicalMaxDrawdownPct}%</b></span><span>Chance the -${d.limits.maxDrawdownKillPct}% kill fires <b class="${cur.chanceKillSwitchPct > 15 ? 'neg' : ''}">${cur.chanceKillSwitchPct}%</b></span><span>Trades that fit 0.01 lots <b>${cur.tradableSharePct}%</b></span></div>
    <svg class="fan" viewBox="0 0 360 145" style="width:100%;max-width:420px;margin-top:6px"><line x1="10" x2="356" y1="${yv(0)}" y2="${yv(0)}" stroke="#8d99b3" stroke-dasharray="4 4"/>${fan}</svg>
    <div class="small"><b>Typical trade size at this level:</b><br>${sizes}</div>
    <div class="small muted">Bars run from a bad to a good year in rand on R${d.equityZar}; white tick = typical. Red = the kill switch fires often. On R10k, gold's 0.01-lot minimum often forces more risk than the target, so low levels skip many gold trades.</div>
    ${pickBack(d, lvl)}`;
}

function riskInfo(d, lvl) {
  if (d.kind === 'scalp') return riskInfo5(d, lvl);
  const P = d.projections, cur = P.find((p) => p.level === lvl);
  const live = d.leaderboard.filter((c) => c.promotable).length;
  const head = `<div class="row spread" style="margin-top:6px"><b>Level ${cur.level}: ${esc(cur.label)}</b><span class="small muted">${cur.leverage}x · ${live ? `${R(cur.positionZar)} per position (target ${R(cur.targetZar)})` : 'no live strategy'}${lvl === d.level ? ' · current' : ''}</span></div>`;
  if (!live) return `${head}<div class="warn">No strategy on this desk survives realistic costs and the hold-out yet, so it sits flat in cash at every level. Research keeps going.</div>`;
  if (!cur.tradable) return `${head}<div class="warn">At this level each position would be ${R(cur.targetZar)}, below the broker minimum of ${R(d.minPositionZar)}. The broker can't fill it, so the desk would sit flat. Pick a higher level or a broker with smaller sizes.</div>${pickBack(d, lvl)}`;
  const vals = P.filter((p) => p.tradable && p.good != null);
  const max = Math.max(...vals.map((p) => p.good)), min = Math.min(...vals.map((p) => p.bad));
  const yv = (v) => 10 + ((max - v) / (max - min || 1)) * 110;
  const fan = P.map((p, i) => { const x = 20 + i * 42; if (!p.tradable) return `<g><text x="${x + 11}" y="70" font-size="9" fill="#8d99b3" text-anchor="middle">min</text><text x="${x + 11}" y="138" font-size="10" fill="#8d99b3" text-anchor="middle">${p.level}</text></g>`; return `<g><rect class="${p.level === lvl ? 'sel' : ''}" x="${x}" y="${yv(p.good)}" width="22" height="${Math.max(2, yv(p.bad) - yv(p.good))}" rx="4" fill="${p.chanceKillSwitchPct > 15 ? '#ef5d5d' : p.chanceKillSwitchPct > 2 ? '#f5b942' : '#3ecf8e'}" opacity="${p.level === lvl ? 1 : 0.55}"/><rect x="${x - 2}" y="${yv(p.typical) - 1.5}" width="26" height="3" fill="#fff"/><text x="${x + 11}" y="138" font-size="10" fill="#8d99b3" text-anchor="middle">${p.level}</text></g>`; }).join('');
  const zero = `<line x1="10" x2="356" y1="${yv(0)}" y2="${yv(0)}" stroke="#8d99b3" stroke-dasharray="4 4"/><text x="356" y="${yv(0) - 3}" font-size="9" fill="#8d99b3" text-anchor="end">R0</text>`;
  return `${head}
    <div class="proj">
      <div><span class="small muted">Bad year (1 in 20)</span><b class="${cls(cur.bad)}">${R(cur.bad)}</b></div>
      <div><span class="small muted">Typical year</span><b class="${cls(cur.typical)}">${R(cur.typical)}</b><span class="small muted">${pct(cur.typicalPct)} of ${R(cur.equity)}</span></div>
      <div><span class="small muted">Good year (1 in 20)</span><b class="${cls(cur.good)}">${R(cur.good)}</b></div>
    </div>
    <div class="row small" style="margin-top:8px"><span>Chance of a losing year <b>${cur.chanceOfLosingYearPct}%</b></span><span>Typical worst dip <b>${cur.typicalMaxDrawdownPct}%</b></span><span>Chance the 10% drawdown kill fires <b class="${cur.chanceKillSwitchPct > 15 ? 'neg' : ''}">${cur.chanceKillSwitchPct}%</b></span><span>Real exposure <b>${cur.effectiveLeverage}x</b> of the desk</span></div>
    <svg class="fan" viewBox="0 0 360 145" style="width:100%;max-width:420px;margin-top:6px">${zero}${fan}</svg>
    <div class="small muted">Each bar runs from a bad year to a good year at that level, in rand on this desk's share; the white tick is a typical year. "min" = below the broker minimum. Red bars trip the drawdown kill often.</div>
    ${cur.level > T.risk.liveCapLevel ? `<div class="warn">Above level ${T.risk.liveCapLevel}: fine on paper, but the live account at this level needs your approval first. The go-live plan starts at level ${T.goLiveRules.maxLevel} or lower.</div>` : ''}
    ${pickBack(d, lvl)}`;
}
const pickBack = (d, lvl) => (lvl !== d.level ? `<div class="row" style="margin-top:8px"><button class="primary" data-applyrisk="${d.id}">Apply level ${lvl} to the paper account</button><button data-cancelrisk="${d.id}">Cancel</button></div>` : '');

function equityChart(curve, color) {
  if (!curve?.length) return '<p class="muted">No trades yet.</p>';
  const W = 600, H = 140, vals = curve.map((c) => c.equity), lo = Math.min(...vals), hi = Math.max(...vals);
  const pts = curve.map((c, i) => `${(i / (curve.length - 1)) * W},${H - 12 - ((c.equity - lo) / (hi - lo || 1)) * (H - 24)}`).join(' ');
  return `<div class="eqchart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:150px;display:block"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg><div class="eqlabels small muted"><span>high ${R(hi)} · low ${R(lo)}</span><span>${esc(curve[0].date)} → ${esc(curve.at(-1).date)}</span></div></div>`;
}

async function loadCombined(levels) {
  const q = new URLSearchParams(levels).toString();
  const r = await api(`/api/risk/combined?${q}`);
  const el = $('#combined'); if (!el) return;
  const p = r.projection;
  el.classList.remove('muted');
  el.innerHTML = p ? `<div class="proj"><div><span class="small muted">Bad year</span><b class="${cls(p.bad)}">${R(p.bad)}</b></div><div><span class="small muted">Typical year</span><b class="${cls(p.typical)}">${R(p.typical)}</b><span class="small muted">${pct(p.typicalPct)}</span></div><div><span class="small muted">Good year</span><b class="${cls(p.good)}">${R(p.good)}</b></div></div><div class="small" style="margin-top:6px">On ${R(T.account.startingEquity)} · levels ${Object.entries(r.levels).map(([k, v]) => `${esc(k)} ${v}`).join(', ')} · losing year ${p.chanceOfLosingYearPct}% · kill fires ${p.chanceKillSwitchPct}%</div>` : 'No live strategies yet.';
}

// ---------------------------------------------------------------- reports / security / org / decisions
function renderReports() {
  const byDay = {};
  for (const r of S.reports) (byDay[r.day] ||= []).push(r);
  $('#view').innerHTML = `<div class="card"><h2>Reports</h2><p class="small muted">18:00: every department that worked sends its manager's report to the Mayor. 18:30: R&D sends its daily improvements report and the Mayor writes your brief.</p>
    ${Object.keys(byDay).sort((a, b) => b - a).map((d) => `<h3>Day ${d}</h3>${byDay[d].map(reportRow).join('')}`).join('') || '<p class="muted">No reports yet. The first ones land at 18:00 on Day 1.</p>'}</div>`;
}

function renderSecurity() {
  $('#view').innerHTML = `<div class="grid g2">
    <div class="card"><div class="row spread"><h2>Cybersecurity team</h2><span class="row"><span class="posture ${S.posture}"></span> <b>${S.posture.toUpperCase()}</b></span></div>
      <p class="small muted">CISO plus Key Custodian, Gateway Sentinel, Secret Scanner, Injection Watch and Health Monitor. They can pause or stop and suspend an agent. They never hold keys and never resume anything.</p>
      <h3>Incidents</h3>${S.incidents.map((i) => `<div class="report-line"><div class="row spread"><b>${esc(i.title)}</b><span><span class="pill ${esc(i.severity)}">${esc(i.severity)}</span> ${i.status === 'open' ? `<button data-resolve="${i.id}">Resolve</button>` : '<span class="pill run">resolved</span>'}</span></div><div class="small">${esc(i.detail)}</div><div class="small muted">${esc(i.agent)} · ${esc(i.simTime || '')} · ${esc(i.action)}</div></div>`).join('') || '<div class="ok">No incidents.</div>'}
    </div>
    <div class="card"><h2>Suspended agents</h2>${Object.entries(S.suspended).map(([id, x]) => `<div class="report-line"><b>${esc(id)}</b> <span class="small muted">by ${esc(x.by)}</span><div class="small">${esc(x.why)}</div><button data-unsuspend="${esc(id)}">Reinstate</button></div>`).join('') || '<p class="muted">None.</p>'}
      <h2 style="margin-top:16px">Key vault</h2><p class="small muted">Shows connected yes/no only. Agents never see keys; only the gateway borrows one for the length of a single call.</p>
      <table><tr><th>Service</th><th>Used by</th><th>Key</th></tr>${S.vault.map((v) => `<tr><td>${esc(v.label)}</td><td class="small muted">${v.usedBy.map(esc).join(', ')}</td><td>${v.connected ? '<span class="pill run">connected</span>' : '<span class="pill">not added</span>'}</td></tr>`).join('')}</table></div>
    <div class="card" style="grid-column:1/-1"><h2>Gateway audit log <span class="muted small">every tool call, secrets redacted</span></h2><table><tr><th>When</th><th>Agent</th><th>Tool</th><th>Outcome</th><th>Note</th></tr>${S.audit.slice(0, 40).map((e) => `<tr><td class="small muted">${esc(e.t.slice(11, 19))}</td><td class="small">${esc(e.agent)}</td><td class="mono small">${esc(e.tool)}</td><td><span class="pill ${e.outcome === 'ok' ? 'run' : e.outcome === 'denied' || e.outcome === 'blocked' ? 'stopped' : 'paused'}">${esc(e.outcome)}</span></td><td class="small">${esc(e.reason || '')}</td></tr>`).join('')}</table></div>
  </div>`;
}

function renderOrg() {
  const all = S.buildings.flatMap((b) => b.people || []);
  const uniq = [...new Map(all.map((p) => [p.id, p])).values()];
  const kids = (pid) => uniq.filter((p) => reportsTo(p) === pid);
  const reportsTo = (p) => (p.id === 'mayor' ? 'shaun' : p.manager && !p.desk ? 'mayor' : p.manager && p.desk ? 'mgr-wall-street' : p.dept === 'wall-street' ? `head-${p.desk}` : `mgr-${p.dept}`);
  const node = (p) => `<li><span class="person" data-agent="${esc(p.id)}" style="display:inline-block;padding:3px 8px"><b>${esc(p.name)}</b> <span class="small muted">${esc(p.role)}</span> <span class="st ${esc(p.status)} small">${esc(p.status === 'idle' ? 'free' : p.status)}</span></span>${kids(p.id).length ? `<ul>${kids(p.id).map(node).join('')}</ul>` : ''}</li>`;
  const mayor = uniq.find((p) => p.id === 'mayor');
  $('#view').innerHTML = `<div class="card org"><h2>Org chart <span class="muted small">${uniq.length} agents · managers on ${esc(mayor.model)}</span></h2><ul style="border:0;padding:0"><li><b>Shaun</b> (owner: approvals, kill and resume)<ul>${node(mayor)}</ul></li></ul></div>`;
}

async function renderDecisions() {
  const md = await (await fetch('/DECISIONS.md')).text();
  $('#view').innerHTML = `<div class="grid g2"><div class="card md" style="grid-column:1/-1"><h2>Decisions made on your behalf</h2>${mdToHtml(md)}</div>
    <div class="card"><h2>Changes you made in the app</h2>${S.decisionsLog.map((d) => `<div class="small"><span class="muted">${esc(d.at)}</span> ${esc(d.what)}</div>`).join('') || '<p class="muted">None yet.</p>'}</div></div>`;
}

function mdToHtml(md) {
  const out = []; let table = null;
  for (const line of md.split('\n')) {
    if (line.startsWith('|')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue;
      if (!table) { const rows = (table = []); out.push(() => `<table>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`)).join('')}</tr>`).join('')}</table>`); }
      table.push(cells); continue;
    }
    table = null;
    if (line.startsWith('# ')) out.push(`<h2>${inline(line.slice(2))}</h2>`);
    else if (line.startsWith('## ')) out.push(`<h3>${inline(line.slice(3))}</h3>`);
    else if (line.startsWith('- ')) out.push(`<div class="small">• ${inline(line.slice(2))}</div>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  return out.map((x) => (typeof x === 'function' ? x() : x)).join('');
}
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');

// ---------------------------------------------------------------- chrome
function renderBottom() {
  const b = S.bottomBar;
  $('#bottom').innerHTML = `<span>Spend <b>${money(b.spendMonth, 2)}</b> / ${money(b.spendCap)}</span><span>Revenue today <b>${money(b.revenueToday, 2)}</b> <span class="badge mock">mock</span></span><span>Month <b>${money(b.revenueMonth, 2)}</b></span><span>Working <b>${b.working}</b> / ${b.agents} agents</span><span>Approvals <b class="${b.approvals ? 'neg' : ''}">${b.approvals}</b></span><span>Incidents <b class="${b.incidents ? 'neg' : ''}">${b.incidents}</b></span>${b.suspended ? `<span>Suspended <b class="neg">${b.suspended}</b></span>` : ''}`;
  $('#clock').textContent = S.clock.label;
  $('#posture').className = `posture ${S.posture}`;
  $('#mode').textContent = S.mode.toUpperCase();
  $('#simToggle').textContent = S.simPaused ? 'Resume sim' : 'Pause sim';
}

async function render(force = false) {
  renderBottom();
  if (tab === 'town') renderTown();
  else if (tab === 'hall' && (hallView === 'command' || force)) await renderHall();
  else if (tab === 'wall' && force) await renderWall();
  else if (tab === 'reports') renderReports();
  else if (tab === 'security') renderSecurity();
  else if (tab === 'org') renderOrg();
  else if (tab === 'decisions' && force) await renderDecisions();
  if (drawer && (drawer.kind !== 'report' || force)) await openDrawer(drawer, true);
}

async function openDrawer(d, refresh = false) {
  drawer = d;
  const body = $('#drawerBody');
  const scroll = $('#drawer').scrollTop;
  body.innerHTML = d.kind === 'building' ? renderBuildingDrawer(d.id) : d.kind === 'agent' ? await renderAgentDrawer(d.id) : await renderReportDrawer(d.id);
  $('#drawer').classList.remove('hidden');
  $('#drawer').classList.toggle('wide', d.kind === 'agent');
  if (refresh) $('#drawer').scrollTop = scroll;
  const pc = body.querySelector('.pc'); if (pc) pc.scrollTop = pc.scrollHeight;
}

const navStack = [];
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-home]')) { w3d?.home(); return; }
  const t = e.target.closest('[data-hallview],[data-wallview],[data-labstatus],[data-labpage],[data-labround],[data-labrefresh],[data-labagent],[data-toggleagent],[data-tab],[data-open],[data-agent],[data-switch],[data-approve],[data-reject],[data-report],[data-close],[data-back],[data-resolve],[data-unsuspend],[data-applyrisk],[data-cancelrisk],[data-labrun],#simToggle');
  if (!t) return;
  const ds = t.dataset;
  if (t.tagName === 'A') e.preventDefault();
  if (ds.hallview) { if (w3d) { w3d.dispose(); w3d = null; } hallView = ds.hallview; tab = 'hall'; document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab)); closeDrawer(); return render(true); }
  if (ds.wallview || ds.labagent) { if (w3d) { w3d.dispose(); w3d = null; } wallView = ds.wallview || 'lab'; if (ds.labagent) { labQ.agent = ds.labagent; labQ.page = 0; } tab = 'wall'; T = null; document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab)); closeDrawer(); return render(true); }
  if ('labstatus' in ds) { labQ.status = ds.labstatus; labQ.page = 0; return renderLab(); }
  if (ds.labpage) { labQ.page = Math.max(0, labQ.page + Number(ds.labpage)); return renderLab(); }
  if ('labround' in ds) { await api('/api/lab5/round', {}); return renderLab(); }
  if ('labrefresh' in ds) return renderLab();
  if (ds.toggleagent) { const [id, v] = ds.toggleagent.split('|'); const r = await api('/api/agent/toggle', { agent: id, on: v === 'on' }); if (!r.ok) toast(r.error); return openDrawer(drawer, true); }
  if (ds.tab) { if (ds.tab === 'hall' && tab !== 'hall') hallView = 'command'; if (ds.tab === 'wall' && tab !== 'wall') wallView = 'floor'; if (ds.tab !== 'town' && w3d) { w3d.dispose(); w3d = null; } tab = ds.tab; document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab)); if (tab === 'wall') T = null; closeDrawer(); return render(true); }
  if (ds.open) { navStack.length = 0; w3d?.focus(ds.open); return openDrawer({ kind: 'building', id: ds.open }); }
  if (ds.agent) { if (drawer) navStack.push(drawer); return openDrawer({ kind: 'agent', id: ds.agent }); }
  if (ds.report) { if (drawer) navStack.push(drawer); return openDrawer({ kind: 'report', id: ds.report }); }
  if ('close' in ds) return closeDrawer();
  if ('back' in ds) return navStack.length ? openDrawer(navStack.pop()) : closeDrawer();
  if (ds.switch) {
    const [scope, id, level] = ds.switch.split('|');
    if (level === 'killed' && !confirmKill(scope, id)) return;
    const r = await api('/api/switch', { scope, id, level });
    if (!r.ok) toast(r.error);
    T = null; return refresh(true);
  }
  if (ds.approve || ds.reject) { await api('/api/approval', { id: ds.approve || ds.reject, decision: ds.approve ? 'approve' : 'reject' }); return refresh(); }
  if (ds.resolve) { await api('/api/incident/resolve', { id: ds.resolve }); return refresh(); }
  if (ds.unsuspend) { await api('/api/unsuspend', { agent: ds.unsuspend }); return refresh(true); }
  if (ds.applyrisk) { await api('/api/risk', { desk: ds.applyrisk, level: pendingLevels[ds.applyrisk] }); delete pendingLevels[ds.applyrisk]; T = null; return refresh(true); }
  if (ds.cancelrisk) { delete pendingLevels[ds.cancelrisk]; return renderWall(); }
  if ('labrun' in ds) { t.textContent = 'Running…'; t.disabled = true; await api('/api/lab/run', {}); T = null; return refresh(true); }
  if (t.id === 'simToggle') { await api('/api/sim', { paused: !S.simPaused }); return refresh(); }
});

// typed confirm without a browser dialog: second click within 4s confirms
let killArm = null;
function confirmKill(scope, id) {
  const key = `${scope}|${id}`;
  if (killArm && killArm.key === key && Date.now() - killArm.at < 4000) { killArm = null; return true; }
  killArm = { key, at: Date.now() };
  toast(`Click Kill again within 4 seconds to kill ${scope === 'global' ? 'everything' : id}. This flattens paper positions.`);
  return false;
}

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.agenttoggle) { const r = await api('/api/agent/toggle', { agent: el.dataset.agenttoggle, on: el.checked }); if (!r.ok) toast(r.error); return renderAgentsBoard(); }
  if (el.id === 'agentBld') { agentQ.building = el.value; return renderAgentsBoard(); }
  if (el.id === 'agentSort') { agentQ.sort = el.value; return renderAgentsBoard(); }
  if (el.id === 'labAgent') { labQ.agent = el.value; labQ.page = 0; return renderLab(); }
  if (el.id === 'labSymbol') { labQ.symbol = el.value; labQ.page = 0; return renderLab(); }
  if (el.id === 'labSort') { labQ.sort = el.value; labQ.page = 0; return renderLab(); }
});
document.addEventListener('keydown', (e) => { if (e.target.id === 'agentSearch' && e.key === 'Enter') { agentQ.q = e.target.value; renderAgentsBoard(); } });

document.addEventListener('input', (e) => {
  if (e.target.dataset.risk) {
    const id = e.target.dataset.risk; pendingLevels[id] = Number(e.target.value);
    const d = T.desks.find((x) => x.id === id);
    e.target.closest('.risk').querySelector('.riskInfo').innerHTML = riskInfo(d, pendingLevels[id]);
    
  }
});

function closeDrawer() { drawer = null; $('#drawer').classList.add('hidden'); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); w3d?.home(); } });
function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.style.cssText = 'position:fixed;bottom:60px;left:50%;transform:translateX(-50%);background:#2b1717;border:1px solid #6b2a2a;padding:10px 14px;border-radius:10px;z-index:50;max-width:90vw'; document.body.append(el); }
  el.textContent = msg; el.style.display = 'block'; clearTimeout(el.__t); el.__t = setTimeout(() => { el.style.display = 'none'; }, 4000);
}

async function refresh(force = false) {
  try { S = await api('/api/state'); await render(force); } catch (e) { if (e.message !== 'auth') console.error(e); }
}

// Don't re-render the Wall Street tab or Decisions on every poll (keeps the slider steady); everything else polls.
refresh(true);
setInterval(() => { if (tab !== 'wall' && tab !== 'decisions' && !(tab === 'hall' && hallView !== 'command')) refresh(); else api('/api/state').then((s) => { S = s; renderBottom(); }).catch(() => {}); }, 2000);
