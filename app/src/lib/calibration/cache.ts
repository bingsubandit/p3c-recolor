// What is slow to compute again and can always be computed again: baked tables and converted fits, in IndexedDB under
// a key of everything they were computed from. Deleting it changes nothing but time. It never takes room from stored
// data: a write that does not fit drops the entries used longest ago first.
import {
  KEYS,
  hasIdb,
  idbDelete,
  idbGet,
  idbKeys,
  idbWrite,
} from '../state/storage';
import { hash53 } from './card';
import { STAGES } from './stages';

interface Entry<T> {
  /** the inputs, whole: a hash collision is no hit */
  of: string;
  used: number;
  value: T;
}

// only another fit method or light model computes otherwise, so a release that has neither keeps the cache
const inputs = (of: string): string =>
  `fit ${STAGES.fit} model ${STAGES.model}|${of}`;
const keyFor = (of: string): string => KEYS.cachePrefix + hash53(of);

export async function cacheGet<T>(of: string): Promise<T | undefined> {
  if (!hasIdb()) return undefined;
  const full = inputs(of);
  const key = keyFor(full);
  try {
    const e = await idbGet<Entry<T>>('kv', key);
    if (e?.of !== full) return undefined;
    void idbWrite('kv', key, { ...e, used: Date.now() });
    return e.value;
  } catch {
    return undefined;
  }
}

/** The cached keys, used longest ago first. */
async function byAge(): Promise<string[]> {
  const out: [string, number][] = [];
  for (const k of await idbKeys('kv'))
    if (k.startsWith(KEYS.cachePrefix))
      out.push([k, (await idbGet<Entry<unknown>>('kv', k))?.used ?? 0]);
  return out.sort((a, b) => a[1] - b[1]).map(([k]) => k);
}

export async function cachePut(of: string, value: unknown): Promise<void> {
  if (!hasIdb()) return;
  const full = inputs(of);
  const entry = { of: full, used: Date.now(), value };
  try {
    if (await idbWrite('kv', keyFor(full), entry)) return;
    for (const old of await byAge()) {
      await idbDelete('kv', old);
      if (await idbWrite('kv', keyFor(full), entry)) return;
    }
  } catch {
    /* no cache then */
  }
}

export async function cacheClear(): Promise<void> {
  try {
    for (const k of await idbKeys('kv'))
      if (k.startsWith(KEYS.cachePrefix)) await idbDelete('kv', k);
  } catch {
    /* ignore */
  }
}
