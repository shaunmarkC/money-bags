// Tiny persistent state store: one JSON file, debounced writes. No database needed for mock mode.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';

export function createStore(dir, initial) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'state.json');
  let state = existsSync(file) ? { ...initial, ...JSON.parse(readFileSync(file, 'utf8')) } : structuredClone(initial);
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(state));
      renameSync(tmp, file);
    }, 250);
  };
  return {
    get: () => state,
    update(fn) { fn(state); save(); return state; },
    reset(next) { state = structuredClone(next); save(); },
    flush() { clearTimeout(timer); writeFileSync(file, JSON.stringify(state)); },
    /** Nightly snapshot to state/backups, keeping the newest `keep`. */
    backup(day, keep = 7) {
      const dir2 = path.join(dir, 'backups');
      mkdirSync(dir2, { recursive: true });
      writeFileSync(path.join(dir2, `state-day-${String(day).padStart(4, '0')}.json`), JSON.stringify(state));
      const files = readdirSync(dir2).filter((f) => f.startsWith('state-day-')).sort();
      for (const f of files.slice(0, Math.max(0, files.length - keep))) unlinkSync(path.join(dir2, f));
    },
  };
}

let seq = 0;
export const uid = (prefix) => `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}`;
