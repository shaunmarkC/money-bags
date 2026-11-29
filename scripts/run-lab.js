// Run the Wall Street research. Usage: npm run lab [-- --rounds 6]
//  - Forex & Gold desk (the focus): N research rounds on 5 years of 5-minute data; the pod learns between rounds
//  - Equities desk (parked): one daily-bar lab run, low priority
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDesks } from '../src/trading/desks.js';
import { runRound5, emptyMemory } from '../src/trading/scalp/lab5m.js';
import { buildScalpResult } from '../src/trading/scalp/desk5m.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(path.join(ROOT, 'config/world.json'), 'utf8'));
const S = path.join(ROOT, 'state');
mkdirSync(S, { recursive: true });
let levels = {};
try { levels = JSON.parse(readFileSync(path.join(S, 'state.json'), 'utf8')).risk.levels; } catch {}
const ri = process.argv.indexOf('--rounds');
const rounds = ri > 0 ? Number(process.argv[ri + 1]) : 4;
const t = Date.now();

const desks = existsSync(path.join(S, 'lab.json')) ? JSON.parse(readFileSync(path.join(S, 'lab.json'), 'utf8')) : {};
Object.assign(desks, runDesks(config, { levels, only: config.trading.desks.filter((d) => d.kind !== 'scalp').map((d) => d.id), onLog: () => {} }));

const fx = config.trading.desks.find((d) => d.kind === 'scalp');
const memFile = path.join(S, 'lab5-memory.json'), genFile = path.join(S, 'lab5-genomes.json');
const memory = existsSync(memFile) ? JSON.parse(readFileSync(memFile, 'utf8')) : emptyMemory();
let genomes = existsSync(genFile) ? JSON.parse(readFileSync(genFile, 'utf8')) : [];
let r;
for (let k = 0; k < rounds; k++) {
  const t0 = Date.now();
  r = runRound5(config, memory);
  genomes = [...r.genomes, ...genomes.filter((g) => g.round > r.meta.round - 3)].slice(0, 6000);
  console.log(`Round ${r.meta.round}: ${r.meta.variantsTested} variants, ${r.candidates.filter((c) => c.passed).length} passed the gates, live board ${r.leaderboard.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
desks[fx.id] = buildScalpResult(config, fx, r, levels[fx.id] ?? fx.defaultLevel);
writeFileSync(memFile, JSON.stringify(memory));
writeFileSync(genFile, JSON.stringify(genomes));
writeFileSync(path.join(S, 'lab.json'), JSON.stringify(desks));

const d = desks[fx.id];
console.log(`\n${fx.name}: live board`);
for (const c of d.leaderboard) console.log(`  ${c.rank}. ${c.name} on ${c.symbol} (built by ${c.builtBy}, round ${c.round}): OOS ${c.oos.rPerYear}R/yr, win ${(c.oos.winRate * 100).toFixed(0)}%, hold-out ${c.holdout?.sumR}R`);
for (const p of d.projections) console.log(`  L${p.level} ${p.label} (${p.riskPct}% per trade): year on R${d.equityZar}: bad R${p.bad ?? 0}, typical R${p.typical ?? 0}, good R${p.good ?? 0}, kill switch ${p.chanceKillSwitchPct ?? 0}%, ${p.tradableSharePct}% of trades fit 0.01 lots`);
console.log(`  Paper (hold-out replay at level ${d.paper.level}): R${d.paper.startingEquity} -> R${d.paper.equity} (${d.paper.returnPct}%), ${d.paper.tradesCount} trades, max DD ${d.paper.maxDrawdownPct}%`);
console.log(`\nDone in ${((Date.now() - t) / 1000).toFixed(0)}s. Saved to state/.`);
