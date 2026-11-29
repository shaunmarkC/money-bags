# Money Bags

An AI agent city: a Mayor and staff in Town Hall, shared departments with their own managers (including Finance), an R&D team, a cybersecurity team, three businesses with their own HQ staff (plus two empty plots), and Wall Street, where the Forex & Gold desk (5-minute, high risk) paper trades one real-sized R10,000 account. Equities are parked.

**Everything runs in MOCK mode.** No API keys, broker accounts or money are connected. Revenue, agent outputs and ad spend are simulated and labelled as mock. The trading research is real: real historical prices, 5 years of real 5-minute bid/ask data, backtests that pay the real spread, commission and slippage, paper trading sized for a real R10,000 account. Money is shown in rand.

## Get it with GitHub Desktop

1. Install GitHub Desktop and sign in.
2. **File → Clone repository → URL**, paste `shaunmarkC/money-bags`, pick a folder, **Clone**.
3. Later, to get updates: open it in GitHub Desktop, **Fetch origin**, then **Pull origin**.
4. Your keys file `secrets.local.json` lives in that same folder. Git ignores it, so it never gets uploaded and pulling never touches it.

## Run it

Needs Node 22 or newer. Run `npm install` once after cloning (and after a pull that changes `package.json`); the only dependency is Anthropic's official Claude SDK.

```bash
npm start            # starts the town on http://127.0.0.1:4321
```

The console prints a one-time login link (`http://127.0.0.1:4321/?token=...`). Open it once; it sets a cookie and the dashboard works from then on. The server only listens on your own machine.

Other commands:

```bash
npm test             # 20 tests: no look-ahead, data, costs, R10k sizing, kill switch, lab learning, gateway, budgets, vault, day cycle
npm run lab -- --rounds 4   # run evolution rounds for Forex & Gold by hand (about 20s a round)
node server.js --no-research    # start without the background research worker
node scripts/fetch-data.js       # re-download the price files
node server.js --fresh           # start the town from Day 0 again
MB_TICK_MS=500 npm start         # faster sim (default: a tick every 2s, a town day is about 3 minutes)
```

## What you'll see

- **Town**: a semi-3D neon city (futuristic Tokyo). Every building has its own size and style for the work inside. Drag to move, scroll to zoom, right-drag to turn. Click a building and it opens floor by floor: working agents at their desks with glowing screens, free agents up in the sky lounge (couch, coffee, ping pong, a chat). **Click a person or a glowing screen** to see that agent's screen, task, steps and every tool call. No WebGL? Open `/?flat` for the 2D map.
- **Town Hall** (click it, or the Town Hall tab): three views up top.
  - **Next steps board**: what each department needs from you, with progress bars to going live.
  - **Agent management**: every agent in one table, switch them on/off, see tasks, tool calls, tokens, spend and level. Click a name for the full agent view.
  - **Command center**: the Mayor's daily brief, kill switches for every business and desk, your approval queue, spend against budget, today's department reports.
- **Wall Street**: two views.
  - **Trading floor**: the R10,000 Forex & Gold desk with its **risk slider** (8 levels: bad, typical and good year in rand, kill-switch odds, lot size), the live board, the paper account, the broker pick, the go-live gates and the prop firm plan.
  - **Evolution lab**: what's being tested right now, the live board, the pod (who finds, builds, kills and what they learned), every strategy ever tested with its stats and who built it, the graveyard with the cause of death, and round history. Research runs in the background every 20 minutes.
- **Click any agent** (in a building or on the agent board): avatar, job, production stats and usage on the left; their screen and current task on the right.
- **Reports**: every end-of-day report. Departments that worked report to the Mayor at 18:00; R&D and the Mayor's brief land at 18:30.
- **Security**: incidents, suspended agents, key vault status (connected yes/no only), gateway audit log.
- **Org chart** and **Decisions** (every call made on your behalf, from `DECISIONS.md`).

## How it's built

```
Shaun
 └─ Mayor Jarvis (Town Hall)
     ├─ Business GMs (Ads Studio, Digital & KDP, Affiliate): own goals and P&L, file work orders
     ├─ Department managers: Research, Scripts, Creative, Social, Email, Ads, Sales, Analytics,
     │   Compliance, Engineering, R&D (13 researchers), Cybersecurity (CISO + 5)
     └─ Head of Wall Street
         ├─ Forex & Gold desk, 5-minute (XAUUSD, EURUSD, GBPUSD, USDJPY, AUDUSD): the focus
         └─ Equities & Indices desk (SPY, QQQ): parked, Sunday research only
```

| Folder | What's in it |
|---|---|
| `src/trading/` | data loader, indicators, strategy rule cards, backtester, fitness and gates, evolution loop, desks, paper trading, risk projections |
| `src/security/` | key vault, redaction and injection scoring, **tool gateway**, cybersecurity team |
| `src/business/` | org chart, work-order templates, the town day cycle |
| `src/command/` | kill switches, reports and the Mayor's brief, dashboard view models |
| `public/` | the dashboard (plain HTML, CSS and JS); `world3d.js` is the 3D town; `assets/` holds the CC0 models (see `assets/LICENSES.md`); `vendor/three/` is three.js (MIT) |
| `playbooks/` | one playbook per department (regenerate with `node scripts/write-playbooks.js`) |
| `config/world.json` | every setting: budget, approvals, desks, risk levels, businesses |
| `data/intraday/` | 5 years of 5-minute bars (bid OHLC + spread) for the five Forex & Gold markets |
| `data/prices/` | daily price files and `SOURCES.md` |
| `state/` | runtime state and the lab result (git-ignored) |

### Safety, in one paragraph

Agents never see a key. Every action goes through the **tool gateway** (`src/security/gateway.js`), which checks, in order: the agent's tool allowlist, kill switches, tainted input (web content with prompt-injection phrases can't drive a post, send or spend), outgoing secrets, budget caps, then the approval rules (spend, publish, client email, live orders and leaderboard promotion wait for you). Only then does it run the call; in live mode the vault lends the key for that one call. Every call is audited with secrets redacted. The cybersecurity team watches the audit log, spend, drawdowns and every output; it can pause, stop or suspend an agent, but only you can resume or kill.

## Going live, one step at a time

**Step 1: real Claude brains (ready now).** Only two jobs think for real: R&D research (Claude with web search, up to 8 a day, Forex & Gold first) and the Mayor's evening brief (up to 2 a day). They spend money on the API but never post, email, spend on ads or trade. Everything else stays mock.

1. Get an API key at console.anthropic.com (Settings → API keys) and add a little credit. Also set a monthly spend limit there as a second safety net.
2. Put the key in `secrets.local.json` in the app folder: `{ "anthropic": "sk-ant-..." }`. Or set the environment variable `MB_KEY_ANTHROPIC`. Never paste a key in a chat.
3. Restart with `npm start`. Town Hall → Next steps board shows "Claude key connected" and today's real spend.
4. Caps (in `config/world.json` → `live`): $1.50 a day and $30 a month of real spend, checked by the gateway before every call. Simulated mock spend never counts against them. To switch real calls off, remove `"brain.think"` from `live.tools` or set a job's `"on"` to `false`.

The town clock runs fast (a town day is about 3 minutes), so the daily quotas are per real calendar day: once they are used, the rest of the day's R&D and briefs are mock again.

**Step 2: demo trading.** Open a free FP Markets cTrader demo account and add its Open API keys as `MB_KEY_BROKER`. The live broker adapter gets built against the demo account. Real money stays off until a strategy passes every go-live gate and you press the button.

**Step 3: business accounts, one at a time.** Each service key (Meta Ads, Etsy, Stripe...) gets its own live adapter. Every outward action (spend, publish, client email) still waits for your approval.
