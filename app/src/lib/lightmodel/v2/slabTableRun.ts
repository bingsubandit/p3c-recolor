// The wall tables off the main thread, one worker, cached by optics.
import {
  computeSlabTable,
  slabKey,
  type SlabOptics,
  type SlabTable,
} from './slabTable';
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import SlabWorker from './slabTable.worker?worker&inline';

/** distinct recipes kept: a palette holds at most a few dozen mixes */
const CACHE_MAX = 256;
const cache = new Map<string, SlabTable>();
const waiting = new Map<string, Promise<SlabTable>>();
const jobs = new Map<
  number,
  { done: (t: SlabTable) => void; fail: (e: Error) => void }
>();
let worker: Worker | null = null;
let next = 0;

function start(): Worker {
  if (worker) return worker;
  const w = new SlabWorker();
  w.onmessage = (e: MessageEvent<{ id: number; table: SlabTable }>) => {
    jobs.get(e.data.id)?.done(e.data.table);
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

/** The table when it is already there, else undefined. */
export const cachedSlabTable = (o: SlabOptics): SlabTable | undefined =>
  cache.get(slabKey(o));

export function loadSlabTable(o: SlabOptics): Promise<SlabTable> {
  const key = slabKey(o);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = waiting.get(key);
  if (!p) {
    p =
      typeof Worker === 'undefined'
        ? Promise.resolve().then(() => computeSlabTable(o))
        : new Promise<SlabTable>((done, fail) => {
            const id = next++;
            jobs.set(id, { done, fail });
            start().postMessage({ id, optics: o });
          });
    p = p.then((table) => {
      if (cache.size >= CACHE_MAX) cache.clear();
      cache.set(key, table);
      return table;
    });
    waiting.set(key, p);
    const settled = () => waiting.delete(key);
    p.then(settled, settled);
  }
  return p;
}
