// Runs one Forex & Gold research round off the main thread, so the town keeps ticking.
import { parentPort, workerData } from 'node:worker_threads';
import { runRound5 } from './lab5m.js';

const { config, memory } = workerData;
let last = 0;
const r = runRound5(config, memory, {
  onProgress: (snap) => { const now = Date.now(); if (now - last > 400 || snap.phase === 'done') { last = now; parentPort.postMessage({ type: 'progress', snap }); } },
});
parentPort.postMessage({ type: 'done', result: r, memory });
