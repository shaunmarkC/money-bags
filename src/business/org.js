// The org chart. Shaun -> the Mayor (Jarvis, in Town Hall) -> department managers -> agents.
// Every department manager sends the Mayor an end-of-day report; the Mayor writes Shaun's daily brief.
// Departments are shared by every business (no duplicate agents); each business has a general
// manager who owns its goals and P&L and files work orders to the departments.
// Models: the Mayor runs on the strongest model, managers on the mid model, agents on the cheapest.
// Each business HQ also has its own small staff for work that belongs to that business only
// (client accounts, store and buyer messages, affiliate links), so the shared departments stay shared.

const D = (id, name, building, manager, agents, tools, blurb) => ({ id, name, building, manager, agents, tools, blurb });

export const DEPARTMENTS = [
  D('research', 'Research', 'Research Lab', ['Iris', 'Research Lead'], [
    ['Trend Scout', 'Finds rising niches, products and hooks'],
    ['Competitor Analyst', 'Tears down competitors and top ads'],
    ['Keyword Miner', 'Pulls search terms for Etsy, Amazon and Pinterest'],
  ], ['web.search', 'web.read', 'brain.write', 'draft.create'], 'Every brief starts here. Web content is treated as untrusted and scanned for injection.'),
  D('scripts', 'Scripts & Copy', 'Writers Room', ['Quill', 'Head of Scripts'], [
    ['Hook Writer', 'Writes hooks and openers'],
    ['Script Writer', 'Writes video scripts, ad scripts and listings'],
    ['Copy Editor', 'Tightens copy and checks claims'],
  ], ['brain.read', 'brain.write', 'draft.create'], 'Writes in house voice from The Brain. Never publishes.'),
  D('creative', 'Creative', 'Creative Studio', ['Vera', 'Creative Director'], [
    ['Image Maker', 'Generates product images, pins and ad creatives'],
    ['Video Editor', 'Cuts Shorts and UGC-style ads'],
    ['Book Designer', 'Colouring-book interiors, covers and planners'],
  ], ['image.generate', 'video.generate', 'draft.create', 'brain.read'], 'Makes assets. Spend per asset is capped.'),
  D('social', 'Social', 'Social Tower', ['Nova', 'Social Lead'], [
    ['Pinterest Pinner', 'Schedules pins'],
    ['Shorts Uploader', 'Uploads YouTube Shorts and TikToks'],
    ['Community Replier', 'Drafts replies to comments'],
  ], ['social.schedule', 'social.publish', 'draft.create'], 'Everything public goes to the approval queue first.'),
  D('email', 'Email', 'Post Office', ['Penn', 'Email Lead'], [
    ['Newsletter Writer', 'Weekly newsletters'],
    ['Sequence Builder', 'Welcome and launch sequences'],
  ], ['email.draft', 'email.send_newsletter', 'email.client', 'draft.create'], 'Sends need approval. Client emails always need approval.'),
  D('ads', 'Paid Ads', 'Ad Agency', ['Max', 'Media Buyer Lead'], [
    ['Campaign Builder', 'Builds Meta and TikTok campaigns'],
    ['Budget Pacer', 'Watches spend against caps'],
    ['Creative Tester', 'Runs A/B tests on creatives'],
  ], ['ads.draft', 'ads.launch', 'ads.set_budget', 'ads.read'], 'Every new spend needs approval and is capped per business.'),
  D('sales', 'Sales', 'Sales Floor', ['Rex', 'Sales Lead'], [
    ['Prospector', 'Finds Shopify brands that fit'],
    ['Outreach Writer', 'Drafts personalised outreach'],
    ['Proposal Builder', 'Builds proposals and audits'],
  ], ['web.search', 'web.read', 'email.client', 'draft.create', 'stripe.read'], 'Outreach is drafted here, sent only after approval.'),
  D('analytics', 'Analytics', 'Data Center', ['Ada', 'Head of Analytics'], [
    ['Revenue Tracker', 'Pulls revenue from Stripe, KDP, Etsy, Gumroad, affiliates'],
    ['Attribution Analyst', 'Works out what drove each sale'],
    ['Experiment Analyst', 'Scores every R&D experiment: did it move the number, keep it or drop it'],
  ], ['stripe.read', 'shopify.read', 'kdp.read', 'etsy.read', 'gumroad.read', 'affiliate.read', 'ads.read', 'brain.write'], 'Read-only on every money system.'),
  D('compliance', 'Compliance', 'Courthouse', ['Lex', 'Compliance Officer'], [
    ['Policy Checker', 'Platform rules, FTC affiliate disclosure, ad policy'],
    ['Copyright Checker', 'Trademark and copyright checks on assets and books'],
  ], ['web.search', 'brain.read', 'draft.create'], 'Checks every outward-facing piece before it reaches the approval queue.'),
  D('finance', 'Finance', 'Bank', ['Midas', 'CFO'], [
    ['Bookkeeper', 'Reconciles every sale, fee and spend in rand each day'],
    ['Tax Clerk', 'Keeps a SARS provisional-tax provision and watches the VAT threshold'],
    ['Treasurer', 'USD to ZAR payouts, cheapest conversion route, funds the trading account'],
  ], ['ledger.read', 'stripe.read', 'kdp.read', 'etsy.read', 'gumroad.read', 'affiliate.read', 'brain.write', 'draft.create'], 'Read-only on money. Turns the mock ledger into a rand P&L and a tax provision. Moves no money.'),
  D('dev', 'Engineering', 'Workshop', ['Bolt', 'Engineering Lead'], [
    ['Builder', 'Builds landing pages, tools and the plot 5 app'],
    ['QA Tester', 'Tests before anything ships'],
  ], ['code.write', 'code.test', 'draft.create'], 'Works in a sandbox. Nothing deploys without approval.'),
  D('rnd', 'R&D', 'R&D Lab', ['Darwin', 'Head of R&D'], [
    ['Trading R&D: Forex & Gold', 'Top priority: short-term (5-minute) forex and gold setups with clear stop loss and take profit, from papers, YouTube, reels and trading socials', 'wall-street', 'daily'],
    ['Trading R&D: Equities (parked)', 'Lowest priority: equity and index ideas, only on Sundays when nothing else is queued', 'wall-street', 'weekly-sunday'],
    ['Research R&D', 'Better ways to find niches and products', 'research'],
    ['Scripts R&D', 'Hooks and formats that are working right now', 'scripts'],
    ['Creative R&D', 'New image and video tools and styles', 'creative'],
    ['Social R&D', 'Platform changes, trends and what is going viral', 'social'],
    ['Email R&D', 'Newsletter growth and deliverability tactics', 'email', 'weekly'],
    ['Ads R&D', 'Ad formats, targeting and creative trends on Meta and TikTok', 'ads'],
    ['Sales R&D', 'Outreach and offer ideas for agency clients', 'sales', 'weekly'],
    ['Analytics R&D', 'Better attribution and reporting', 'analytics', 'weekly'],
    ['Compliance R&D', 'New platform rules and law changes', 'compliance', 'weekly'],
    ['Engineering R&D', 'New agent tools, frameworks and Claude features', 'dev', 'weekly'],
    ['Finance R&D', 'Tax rules, payout routes and cheaper ways to convert USD to rand', 'finance', 'weekly'],
    ['Security R&D', 'New attack patterns, prompt-injection tricks and fixes', 'cyber', 'weekly'],
  ], ['web.search', 'web.read', 'youtube.search', 'social.search', 'brain.write', 'draft.create', 'brain.think'], 'One researcher per department. Money-making departments and both desks are scanned daily; support departments weekly (Mondays), which halves the duplicate web reading. Sends the Mayor an R&D report every day, and every idea becomes an experiment a GM can run.'),
  D('cyber', 'Cybersecurity', 'Cyber HQ', ['Sentinel Prime', 'CISO'], [
    ['Key Custodian', 'Owns the vault: checks keys are present, scoped and never exposed'],
    ['Gateway Sentinel', 'Watches every tool call for denied tools, odd spend and bursts'],
    ['Secret Scanner', 'Scans drafts, logs, The Brain and state for secret-shaped text'],
    ['Injection Watch', 'Scores web pages and emails for prompt injection and taints them'],
    ['Health Monitor', 'Watches uptime, stuck work, desk drawdowns and loss limits'],
  ], ['security.scan', 'security.pause', 'security.stop', 'brain.write'], 'Responsible for everything running safely and well. Can pause or stop; never holds keys, never resumes.'),
];

// Wall Street: a shared quant pod finds and tests strategies for both desks (research does not need
// to be split to keep volatility apart; money does). Each desk keeps its own head, portfolio manager,
// risk manager and execution trader, its own account slice, leaderboard, kill switch and risk level.
export const WALL_STREET = {
  id: 'wall-street',
  name: 'Wall Street',
  manager: ['Gordon', 'Head of Wall Street'],
  pod: [
    ['Scout', 'Finds short-term forex and gold ideas from papers, books, reels and the R&D notes (equities only when nothing else is queued)'],
    ['Designer', 'Turns ideas into testable rule cards'],
    ['Mutator', 'Evolves entry rules and filters; keeps score of which changes help and tries those more'],
    ['Tuner', 'Works the stop loss, take profit, break-even and trailing stop on every variant'],
    ['Verifier', 'Checks for look-ahead, data errors and realistic costs'],
    ['Quant', 'Runs the validation gates and the hold-out'],
  ],
  roles: [
    ['Portfolio Manager', 'Builds the desk leaderboard with a correlation cap'],
    ['Risk Manager', 'Sizes every position in rand, applies the risk level, loss limits and drawdown kill'],
    ['Execution Trader', 'Places paper orders, rounds to broker minimums, checks fills against the model'],
  ],
  deskHeads: { equities: ['Ivy', 'Head of Equities & Indices'], 'fx-commodities': ['Kofi', 'Head of Forex & Gold'] },
  tools: ['backtest.run', 'broker.paper_order', 'broker.live_order', 'trading.promote', 'brain.read', 'brain.write'],
};

export const TOWN_HALL_STAFF = [
  ['Chief of Staff', 'Turns the day\'s approvals into one ranked digest for Shaun and chases anything about to expire'],
  ['Town Planner', 'Scores each business weekly and says when plot 4 or 5 is ready for the next business'],
];

// Business HQ staff: work that belongs to one business only.
export const BUSINESS_STAFF = {
  'ads-studio': [
    ['Account Manager', 'Runs signed clients: weekly results reports, creative refresh, renewals', ['brain.read', 'draft.create', 'email.client', 'ads.read']],
    ['Client Support', 'Onboarding and client questions from approved templates', ['brain.read', 'draft.create', 'support.reply']],
  ],
  'digital-kdp': [
    ['Store Manager', 'Listings, prices, reviews and buyer messages on KDP, Etsy and Gumroad', ['brain.read', 'draft.create', 'store.read', 'support.reply', 'kdp.upload']],
    ['Catalogue Planner', 'Release calendar, series and seasonal launches', ['brain.read', 'brain.write', 'draft.create']],
  ],
  affiliate: [
    ['Link Manager', 'Checks affiliate links, disclosures and broken pages every day', ['brain.read', 'draft.create', 'links.check']],
    ['Partnerships Manager', 'Joins affiliate programs and asks for better rates', ['brain.read', 'draft.create', 'web.search', 'web.read']],
  ],
};

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Flatten everything into agents with ids, reporting lines and tool allowlists. */
export function buildOrg(config) {
  const agents = [];
  const add = (a) => { agents.push(a); return a; };
  const M = config.models;
  add({ id: 'mayor', name: 'Mayor Jarvis', role: 'Mayor (head of the town)', dept: 'command', reportsTo: 'shaun', model: M.mayor || M.planner, manager: true, tools: ['brain.read', 'brain.write', 'draft.create', 'brain.think'] });
  // Town Hall staff: the Mayor no longer does everything alone
  for (const [role, job] of TOWN_HALL_STAFF) add({ id: `command-${slug(role)}`, name: role, role, job, dept: 'command', reportsTo: 'mayor', model: M.worker, tools: ['brain.read', 'brain.write', 'draft.create', 'ledger.read'] });

  for (const b of config.businesses.filter((x) => !x.empty)) {
    const gm = add({ id: `gm-${b.id}`, name: `${b.name} GM`, role: 'General manager', dept: 'business', business: b.id, reportsTo: 'mayor', model: M.planner, manager: true, tools: ['brain.read', 'brain.write', 'draft.create'] });
    for (const [role, job, tools] of BUSINESS_STAFF[b.id] || []) add({ id: `${b.id}-${slug(role)}`, name: role, role, job, dept: 'business', business: b.id, reportsTo: gm.id, model: M.worker, tools });
  }
  for (const d of DEPARTMENTS) {
    const mgr = add({ id: `mgr-${d.id}`, name: d.manager[0], role: d.manager[1], dept: d.id, reportsTo: 'mayor', model: M.planner, manager: true, tools: d.tools });
    for (const [role, job, serves, cadence] of d.agents) add({ id: `${d.id}-${slug(role)}`, name: role, role, job, serves, cadence: cadence || (d.id === 'rnd' ? 'daily' : undefined), dept: d.id, reportsTo: mgr.id, model: M.worker, tools: d.tools.filter((t) => d.id !== 'cyber' || !t.startsWith('security.stop')) });
  }
  const ws = add({ id: 'mgr-wall-street', name: WALL_STREET.manager[0], role: WALL_STREET.manager[1], dept: 'wall-street', reportsTo: 'mayor', model: M.mayor || M.planner, manager: true, tools: WALL_STREET.tools });
  const deskTools = WALL_STREET.tools.filter((t) => t !== 'trading.promote' && t !== 'broker.live_order');
  for (const [role, job] of WALL_STREET.pod) add({ id: `ws-${slug(role)}`, name: role, role, job, dept: 'wall-street', team: 'pod', reportsTo: ws.id, model: M.worker, tools: deskTools.filter((t) => t !== 'broker.paper_order') });
  for (const desk of config.trading.desks) {
    const [n, r] = WALL_STREET.deskHeads[desk.id];
    const head = add({ id: `head-${desk.id}`, name: n, role: r, dept: 'wall-street', desk: desk.id, reportsTo: ws.id, model: M.planner, manager: true, tools: WALL_STREET.tools });
    for (const [role, job] of WALL_STREET.roles) add({ id: `${desk.id}-${slug(role)}`, name: role, role, job, dept: 'wall-street', desk: desk.id, reportsTo: head.id, model: M.worker, tools: deskTools });
  }
  return agents;
}
