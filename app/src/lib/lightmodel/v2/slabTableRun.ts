// The peeled view's rows (wall tables) off the main thread, one worker, cached by optics and wall depth.
import type { LightRow } from '../../peelLight';
import { lightRow } from './lightRow';
import { slabKey, type SlabOptics } from './slabTable';
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import SlabWorker from './slabTable.worker?worker&inline';

/** distinct recipes kept: a palette holds at most a few dozen mixes */
const CACHE_MAX = 256;
const cache = new Map<string, LightRow>();
const waiting = new Map<string, Promise<LightRow>>();
const jobs = new Map<
  number,
  { done: (row: LightRow) => void; fail: (e: Error) => void }
>();
let worker: Worker | null = null;
let next = 0;

function start(): Worker {
  if (worker) return worker;
  const w = new SlabWorker();
  w.onmessage = (e: MessageEvent<{ id: number; row: LightRow }>) => {
    jobs.get(e.data.id)?.done(e.data.row);
    jobs.delete(e.data.id);
  };
  w.onerror = (e) => {
    for (const j of jobs.values()) j.fail(new Error(e.message));
    jobs.clear();
    w.terminate();
    worker = null;
  };
  worker = w;
  return w;
}

const keyOf = (o: SlabOptics, wall: number) => `${slabKey(o)}|${wall}`;

/** The row when it is already there, else undefined. */
export const cachedLightRow = (
  o: SlabOptics,
  wall: number,
): LightRow | undefined => cache.get(keyOf(o, wall));

export function loadLightRow(o: SlabOptics, wall: number): Promise<LightRow> {
  const key = keyOf(o, wall);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = waiting.get(key);
  if (!p) {
    p =
      typeof Worker === 'undefined'
        ? Promise.resolve().then(() => lightRow(o, wall))
        : new Promise<LightRow>((done, fail) => {
            const id = next++;
            jobs.set(id, { done, fail });
            start().postMessage({ id, optics: o, wall });
          });
    p = p.then((row) => {
      if (cache.size >= CACHE_MAX) cache.clear();
      cache.set(key, row);
      return row;
    });
    waiting.set(key, p);
    const settled = () => waiting.delete(key);
    p.then(settled, settled);
  }
  return p;
}
