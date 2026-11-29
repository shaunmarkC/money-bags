// Work-order templates per department. In mock mode the "result" is a plausible simulated outcome,
// always labelled mock. When keys are added, the same work orders run through real tools.
// steps: what the agent's screen shows while it works. tools: gateway calls made along the way.
// outward: the final tool that touches the public or spends money (goes to compliance, then approval).

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const n = (rng, lo, hi) => Math.round(lo + rng() * (hi - lo));

const NICHE = {
  'ads-studio': { things: ['skincare brand', 'candle brand', 'haircare brand', 'home fragrance store', 'bedding brand'], product: 'Shopify brand' },
  'digital-kdp': { things: ['cottagecore mushroom colouring book', 'cozy cafe colouring book', '2027 undated planner', 'habit tracker printable', 'cozy cat colouring book'], product: 'listing' },
  affiliate: { things: ['standing desk', 'ergonomic chair', 'monitor arm', 'desk mat', 'webcam light', 'mechanical keyboard'], product: 'review' },
};
export const thing = (rng, biz) => pick(rng, NICHE[biz]?.things || ['product']);

export const TASKS = {
  research: [
    { key: 'find', title: (r, b) => `Find 5 rising ${b === 'ads-studio' ? 'Shopify brands to pitch' : b === 'affiliate' ? 'desk-gear products' : 'colouring niches'}`, hours: 2, tools: ['web.search', 'web.read'],
      steps: ['Searching trends and marketplaces', 'Reading top listings', 'Scoring demand vs competition', 'Writing the shortlist'],
      result: (r, b) => `Shortlist of 5. Top pick: ${thing(r, b)} (demand score ${n(r, 62, 91)}/100, competition ${pick(r, ['low', 'medium'])}).` },
    { key: 'teardown', title: (r, b) => `Competitor teardown: ${thing(r, b)}`, hours: 1.5, tools: ['web.search', 'web.read'],
      steps: ['Pulling competitor pages', 'Comparing price, reviews and hooks', 'Noting gaps we can win'],
      result: (r) => `${n(r, 3, 6)} competitors reviewed. Gap found: ${pick(r, ['no bundle offer', 'weak thumbnails', 'no video demos', 'poor reviews on durability'])}.` },
  ],
  scripts: [
    { key: 'hooks', title: (r, b) => `Write 3 hooks + script for ${thing(r, b)}`, hours: 1.5, tools: ['brain.read', 'draft.create'],
      steps: ['Reading the brief and house voice from The Brain', 'Drafting 10 hooks', 'Picking the best 3', 'Writing the full script'],
      result: (r) => `3 hooks and a ${n(r, 25, 45)}s script drafted. Strongest hook: "${pick(r, ['Stop scrolling if your desk looks like this', 'I tested 7 of these so you do not have to', 'This took me 4 minutes to colour', 'Your ads are boring. Here is why'])}"` },
    { key: 'listing', title: (r, b) => `Write listing copy for ${thing(r, b)}`, hours: 1, tools: ['draft.create'],
      steps: ['Pulling keywords from Research', 'Writing title and bullets', 'Copy edit pass'],
      result: (r) => `Title, ${n(r, 5, 7)} bullets and description drafted with ${n(r, 8, 13)} target keywords.` },
  ],
  creative: [
    { key: 'assets', title: (r, b) => `Make ${b === 'digital-kdp' ? 'cover + 10 interior pages' : '6 ad creatives'} for ${thing(r, b)}`, hours: 3, tools: ['image.generate', 'image.generate', 'draft.create'],
      steps: ['Reading the brief', 'Generating concepts', 'Picking and upscaling', 'Exporting files'],
      result: (r, b) => (b === 'digital-kdp' ? `Cover and 10 pages exported (300 dpi).` : `6 creatives in 3 styles exported for testing.`) },
    { key: 'short', title: (r, b) => `Cut a 30s Short for ${thing(r, b)}`, hours: 2, tools: ['video.generate'],
      steps: ['Laying out scenes from the script', 'Generating b-roll', 'Adding captions', 'Rendering'],
      result: () => '30s vertical video rendered with captions.' },
  ],
  social: [
    { key: 'schedule', title: (r, b) => `Schedule ${b === 'affiliate' ? '10 pins' : '5 posts'} for ${thing(r, b)}`, hours: 1, tools: ['draft.create'], outward: 'social.schedule',
      steps: ['Pulling approved creatives', 'Writing captions and alt text', 'Building the schedule'],
      result: (r) => `${n(r, 5, 10)} posts queued for ${pick(r, ['Pinterest', 'Pinterest and Shorts', 'TikTok and Shorts'])}.` },
  ],
  email: [
    { key: 'newsletter', title: (r, b) => `Draft this week's newsletter (${b === 'affiliate' ? 'desk setup picks' : 'new releases'})`, hours: 1.5, tools: ['email.draft', 'draft.create'], outward: 'email.send_newsletter',
      steps: ['Gathering this week’s content', 'Writing subject lines', 'Drafting the body', 'Adding affiliate disclosure'],
      result: (r) => `Newsletter drafted, ${n(r, 3, 5)} subject lines to A/B test.` },
  ],
  ads: [
    { key: 'campaign', title: (r, b) => `Build a test campaign for ${thing(r, b)}`, hours: 2, tools: ['ads.draft', 'ads.read'], outward: 'ads.launch', amountUsd: 15,
      steps: ['Picking audiences', 'Loading creatives', 'Setting a $15 test budget', 'Final check'],
      result: () => 'Campaign built with 3 ad sets and a $15 test budget.' },
  ],
  sales: [
    { key: 'prospect', title: () => 'Prospect 10 Shopify brands and draft outreach', hours: 2, tools: ['web.search', 'web.read', 'draft.create'], outward: 'email.client',
      steps: ['Finding brands running weak ads', 'Auditing their ad library', 'Writing personalised emails'],
      result: (r) => `10 brands found, ${n(r, 3, 6)} strong fits, outreach drafted.` },
  ],
  analytics: [
    { key: 'numbers', title: (r, b) => `Pull today's numbers for ${b}`, hours: 1, tools: ['stripe.read', 'kdp.read', 'etsy.read', 'gumroad.read', 'affiliate.read'],
      steps: ['Reading revenue sources', 'Matching sales to campaigns', 'Updating the command center'],
      result: () => 'Revenue and costs reconciled (mock sources).' },
  ],
  compliance: [
    { key: 'check', title: (r, b, parent) => `Compliance check: ${parent || 'outward work'}`, hours: 0.5, tools: ['brain.read', 'web.search'],
      steps: ['Reading the piece and its sources', 'Platform rules, disclosure and claims check', 'Trademark and copyright check'],
      result: () => 'Checked against platform rules, FTC/ASA disclosure, claims and trademarks.' },
  ],
  command: [
    { key: 'digest', role: 'chief-of-staff', title: () => 'Approval digest for Shaun: rank what is waiting, flag what expires', hours: 1, tools: ['brain.read', 'draft.create'],
      steps: ['Reading every pending approval', 'Ranking by money and risk', 'Writing a one-screen digest'],
      result: (r) => `Digest ready: ${n(r, 1, 4)} item(s), highest-value first, anything expiring tomorrow marked.` },
    { key: 'plots', role: 'town-planner', title: () => 'Weekly town plan: is a plot ready for the next business?', hours: 1.5, tools: ['ledger.read', 'brain.read', 'draft.create'], weekly: true,
      steps: ['Scoring each business on revenue, margin and hours of agent time', 'Checking shared departments have spare capacity', 'Writing the recommendation'],
      result: () => 'Not yet: the first three businesses need 8 weeks of real revenue before plot 4 opens (mock).' },
  ],
  finance: [
    { key: 'reconcile', title: () => 'Reconcile yesterday: every sale, fee and spend in rand', hours: 1, tools: ['ledger.read', 'stripe.read', 'kdp.read', 'affiliate.read'],
      steps: ['Pulling the ledger and spend log', 'Matching payouts to sales', 'Converting to rand', 'Posting the P&L'],
      result: (r) => `Ledger reconciled, ${n(r, 0, 2)} small difference(s) explained (mock).` },
    { key: 'tax', title: () => 'Weekly tax provision (SARS provisional tax) and VAT threshold check', hours: 1.5, tools: ['ledger.read', 'draft.create'], weekly: true,
      steps: ['Totalling taxable income for the year so far', 'Setting aside a provision', 'Checking turnover against the VAT threshold'],
      result: (r) => `Provision set at ${n(r, 18, 27)}% of profit so far (estimate; confirm with a tax practitioner). Turnover far below the VAT threshold.` },
    { key: 'treasury', title: () => 'Weekly treasury: USD payouts to rand and trading account funding', hours: 1, tools: ['ledger.read', 'draft.create'], weekly: true,
      steps: ['Checking USD balances waiting to pay out', 'Comparing conversion routes', 'Checking the R10k trading account is fully funded'],
      result: () => 'Payouts batched to cut conversion fees. Trading account: R10,000 paper, no top-up needed.' },
  ],
  business: {
    'ads-studio': [
      { key: 'client-report', role: 'account-manager', title: () => 'Weekly results report for signed clients', hours: 1.5, tools: ['ads.read', 'draft.create'], outward: 'email.client', weekly: true,
        steps: ['Pulling each client’s ad results', 'Writing wins, losses and next tests', 'Attaching the creative refresh plan'],
        result: () => 'Client report drafted with results and next week’s tests.' },
      { key: 'support', role: 'client-support', title: () => 'Answer client and lead questions', hours: 1, tools: ['brain.read', 'draft.create'], outward: 'support.reply',
        steps: ['Reading the inbox', 'Matching each question to an approved template', 'Escalating anything off-template'],
        result: (r) => `${n(r, 1, 5)} replies sent from templates, ${n(r, 0, 1)} escalated to the GM.` },
    ],
    'digital-kdp': [
      { key: 'store', role: 'store-manager', title: () => 'Buyer messages, reviews and prices on KDP, Etsy, Gumroad', hours: 1, tools: ['store.read', 'draft.create'], outward: 'support.reply',
        steps: ['Reading buyer messages and new reviews', 'Replying from templates', 'Checking prices against competitors'],
        result: (r) => `${n(r, 2, 8)} buyer messages answered, ${n(r, 0, 3)} new reviews logged.` },
      { key: 'calendar', role: 'catalogue-planner', title: () => 'Update the release calendar', hours: 1, tools: ['brain.read', 'brain.write'], weekly: true,
        steps: ['Checking what is in production', 'Lining up seasonal launches', 'Writing the next 4 weeks'],
        result: () => 'Release calendar updated for the next 4 weeks.' },
    ],
    affiliate: [
      { key: 'links', role: 'link-manager', title: () => 'Daily link and disclosure check', hours: 1, tools: ['links.check'],
        steps: ['Crawling every affiliate link', 'Checking disclosures sit above the fold', 'Fixing broken or out-of-stock links'],
        result: (r) => `${n(r, 0, 4)} broken or out-of-stock link(s) swapped, disclosures OK.` },
      { key: 'partners', role: 'partnerships-manager', title: () => 'Find better-paying affiliate programs', hours: 1.5, tools: ['web.search', 'web.read'], weekly: true,
        steps: ['Listing programs for our top products', 'Comparing commission and cookie length', 'Drafting applications'],
        result: (r) => `${n(r, 1, 3)} program(s) pay more than Amazon for our top products; applications drafted.` },
    ],
  },
  dev: [
    { key: 'landing', title: () => 'Build a landing page for the lead magnet', hours: 3, tools: ['code.write', 'code.test'],
      steps: ['Scaffolding the page', 'Writing copy blocks', 'Running tests in the sandbox'],
      result: () => 'Page built and tested in the sandbox; not deployed.' },
  ],
};

// Projects: work flows through departments in order, so nothing is made that nobody uses.
// Each GM keeps up to 2 projects open. The last stage is the outward one (compliance, then Shaun).
export const PIPELINES = {
  'ads-studio': [
    { name: 'Creative sprint', stages: [['research', 'teardown'], ['scripts', 'hooks'], ['creative', 'assets'], ['ads', 'campaign']] },
  ],
  'digital-kdp': [
    { name: 'Book launch', stages: [['research', 'find'], ['creative', 'assets'], ['scripts', 'listing'], ['business', 'publish']] },
    { name: 'Promo push', stages: [['scripts', 'hooks'], ['creative', 'short'], ['social', 'schedule']] },
  ],
  affiliate: [
    { name: 'Review video', stages: [['research', 'find'], ['scripts', 'hooks'], ['creative', 'short'], ['social', 'schedule']] },
  ],
};
export const PUBLISH_TASK = { key: 'publish', role: 'store-manager', title: (r, b) => `Publish ${thing(r, b)} to KDP and Etsy`, hours: 1, tools: ['store.read', 'draft.create'], outward: 'kdp.upload',
  steps: ['Filling in the listing', 'Uploading files', 'Final preview'], result: () => 'Listing ready to go live (waiting for approval).' };

export const taskByKey = (dept, key, business) => {
  if (dept === 'business') return key === 'publish' ? PUBLISH_TASK : (TASKS.business[business] || []).find((t) => t.key === key);
  return (TASKS[dept] || []).find((t) => t.key === key);
};

// R&D: one researcher per department, each scanning social media, YouTube and the web.
const RND_IDEAS = {
  'wall-street': ['A trader on YouTube shows a gold New York open breakout with a 2R target; queued as a 5m rule card', 'London-session liquidity sweep on GBP/USD: wait for the Asian low to be run, enter on the reclaim', 'News filter idea: skip 5m entries 15 minutes either side of US CPI and NFP (spreads blow out)', 'Gold momentum after a 1-hour range break, managed with a break-even move at 1R', 'Partial take profit at 1R and trail the rest: worth testing against a single fixed TP', 'Equities (parked, low priority): turn-of-month seasonality on SPY could be a new filter'],
  'wall-street:equities': ['Turn-of-month seasonality on SPY could be a new filter (parked desk)', 'A paper on overnight drift in index ETFs suggests a close-to-open variant (parked desk)'],
  research: ['Etsy search shows "cozy" colouring terms up week on week', 'TikTok Creative Center lists desk-setup content as a rising category', 'Pinterest Trends shows planner searches climbing ahead of January'],
  scripts: ['Hooks that open with a result before the setup are outperforming on Shorts this month', 'Creators are using "I tested X so you don’t have to" for affiliate reviews'],
  creative: ['A new image model gives cleaner line art for colouring pages', 'UGC-style talking-head ads are beating polished product shots for beauty brands'],
  social: ['Pinterest now favours fresh pins over repins; schedule new pins daily', 'YouTube Shorts with on-screen text in the first second hold viewers longer'],
  email: ['Plain-text newsletters are getting higher click rates than designed ones in creator niches', 'A welcome sequence with a freebie on day 0 lifts first-week opens'],
  ads: ['Meta Advantage+ shopping campaigns are cutting test costs for small Shopify brands', 'TikTok Spark Ads on creator posts are outperforming dark posts'],
  sales: ['Leading outreach with a free 3-ad audit video gets more replies than a pitch', 'Brands that just raised prices are good prospects for creative refreshes'],
  analytics: ['UTM tags on every pin would let us credit Pinterest properly', 'Weekly cohort view would show which niche keeps buying'],
  compliance: ['Amazon KDP updated AI-content disclosure rules; checklist updated', 'FTC guidance: affiliate disclosure must be above the fold'],
  dev: ['Claude Agent SDK subagents could run each department manager with its own context', 'A Hermes-style skill library would let agents save reusable procedures'],
  command: [
    { key: 'digest', role: 'chief-of-staff', title: () => 'Approval digest for Shaun: rank what is waiting, flag what expires', hours: 1, tools: ['brain.read', 'draft.create'],
      steps: ['Reading every pending approval', 'Ranking by money and risk', 'Writing a one-screen digest'],
      result: (r) => `Digest ready: ${n(r, 1, 4)} item(s), highest-value first, anything expiring tomorrow marked.` },
    { key: 'plots', role: 'town-planner', title: () => 'Weekly town plan: is a plot ready for the next business?', hours: 1.5, tools: ['ledger.read', 'brain.read', 'draft.create'], weekly: true,
      steps: ['Scoring each business on revenue, margin and hours of agent time', 'Checking shared departments have spare capacity', 'Writing the recommendation'],
      result: () => 'Not yet: the first three businesses need 8 weeks of real revenue before plot 4 opens (mock).' },
  ],
  finance: ['A multi-currency account cuts USD to ZAR conversion fees on payouts', 'Provisional tax dates: set aside before each deadline, not after'],
  cyber: ['New prompt-injection trick hides instructions in image alt text; Injection Watch rule added', 'Rotate keys every 90 days; Key Custodian reminder set'],
};
const SOURCES = ['YouTube', 'Instagram reels', 'X / Twitter', 'Reddit', 'TikTok', 'research papers', 'blogs and newsletters', 'Hacker News'];

export function rndTask(rng, serves) {
  return {
    title: `Daily scan for ${serves} improvements`, hours: 2, tools: ['youtube.search', 'social.search', 'web.search', 'web.read', 'brain.write'],
    steps: [`Scanning ${pick(rng, SOURCES)}`, `Scanning ${pick(rng, SOURCES)}`, 'Checking claims against a second source', 'Writing the finding to The Brain'],
    result: () => `${pick(rng, RND_IDEAS[serves] || ['No new ideas today'])} (source: ${pick(rng, SOURCES)}; mock finding)`,
    ice: ICE(rng),
    rnd: true,
  };
}

export const pickTask = (rng, dept) => (Array.isArray(TASKS[dept]) && TASKS[dept].length ? pick(rng, TASKS[dept].filter((t) => !t.weekly).length ? TASKS[dept].filter((t) => !t.weekly) : TASKS[dept]) : null);

const ICE = (rng) => n(rng, 3, 9) * n(rng, 3, 9) * n(rng, 4, 9);
export function experimentTask(rng, idea) {
  return {
    title: `Experiment: ${idea.text.replace(/^IDEA:\s*/, '').split(' · ')[0].split(';')[0].split(' (source')[0].slice(0, 70)}`, hours: 1.5, tools: ['brain.read', 'draft.create'],
    steps: ['Reading the R&D note and its source', 'Setting up a small A/B test', 'Running it on a slice of today’s work', 'Logging the result for Analytics'],
    result: (r) => (r() < 0.4 ? `Kept: beat the control by ${n(r, 4, 22)}% (mock)` : `Dropped: no clear lift over the control (mock)`),
  };
}
export { ICE };
export { pick, n };
