// By-eye color corrections: after printing the palette strip the user records the color they actually
// see for a recipe. The observed color replaces the predicted one (all angles shifted by the same Lab
// delta as the 90 degree color) in the optimizer and preview.
import {
  labToLin,
  linToHex,
  linToLab,
  hexToLin,
  type Lab,
  type RGB,
} from './color';
import {
  basePredictedLin,
  recipeFromKey,
  recipeKey,
  setLabDeltaHook,
  subscribeTable,
} from './optimizer';
import type { Recipe } from './types';

export const STORAGE_KEY = 'p3c-recolor.corrections.v1';
export { recipeKey };

export type Observations = Record<string, RGB>;

const obs = new Map<string, RGB>();
const deltaCache = new Map<string, Lab | undefined>();
const listeners = new Set<() => void>();
let version = 0;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function persist(): void {
  try {
    const s = storage();
    if (!s) return;
    if (obs.size === 0) s.removeItem(STORAGE_KEY);
    else s.setItem(STORAGE_KEY, JSON.stringify(toJSON()));
  } catch {
    /* storage unavailable or full: corrections still work for this session */
  }
}

function changed(): void {
  deltaCache.clear();
  version++;
  persist();
  for (const l of listeners) l();
}

const valid = (lin: unknown): lin is RGB =>
  Array.isArray(lin) &&
  lin.length === 3 &&
  lin.every((x) => typeof x === 'number' && Number.isFinite(x));
const clamp01 = (lin: RGB): RGB =>
  [0, 1, 2].map((i) => Math.min(1, Math.max(0, lin[i]))) as RGB;

export const getVersion = (): number => version;
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const getObserved = (key: string): RGB | undefined => obs.get(key);
export const isCorrected = (key: string): boolean => obs.has(key);
export const count = (): number => obs.size;

export function setObserved(key: string, lin: RGB): void {
  if (!valid(lin) || !recipeFromKey(key)) return;
  obs.set(key, clamp01(lin));
  changed();
}
export function setObservedHex(key: string, hex: string): void {
  setObserved(key, hexToLin(hex));
}
export function reset(key: string): void {
  if (obs.delete(key)) changed();
}
export function clearAll(): void {
  if (obs.size) {
    obs.clear();
    changed();
  }
}

/**
 * Hook point for a later photo-measurement feature: feed the measured linear-light sRGB color of a
 * printed recipe (key from recipeKey()).
 */
export function setFromMeasurement(recipeKey: string, lin: RGB): void {
  setObserved(recipeKey, lin);
}

/** Lab delta (observed - predicted at 90 deg) for a recipe key; undefined if not corrected. */
export function labDelta(key: string): Lab | undefined {
  if (!obs.size) return undefined;
  if (deltaCache.has(key)) return deltaCache.get(key);
  let d: Lab | undefined;
  const o = obs.get(key);
  const r = o && recipeFromKey(key);
  if (o && r) {
    const p = linToLab(basePredictedLin(r, 90));
    const q = linToLab(o);
    d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  }
  deltaCache.set(key, d);
  return d;
}

/** Predicted (uncorrected) color of a recipe at 90 deg, as hex. */
export const predictedHex = (r: Recipe): string =>
  linToHex(basePredictedLin(r, 90));

export type Nudge =
  | 'lighter'
  | 'darker'
  | 'warmer'
  | 'cooler'
  | 'moreSaturated'
  | 'lessSaturated';
/** Small CIELAB step applied to a color. */
export function nudgeLin(lin: RGB, kind: Nudge): RGB {
  const [L, a, b] = linToLab(lin);
  let n: Lab;
  switch (kind) {
    case 'lighter':
      n = [Math.min(100, L + 3), a, b];
      break;
    case 'darker':
      n = [Math.max(0, L - 3), a, b];
      break;
    case 'warmer':
      n = [L, a + 1.5, b + 3];
      break;
    case 'cooler':
      n = [L, a - 1.5, b - 3];
      break;
    case 'moreSaturated':
      n = [L, a * 1.12, b * 1.12];
      break;
    case 'lessSaturated':
      n = [L, a / 1.12, b / 1.12];
      break;
  }
  return labToLin(n);
}

export function toJSON(): {
  app: string;
  version: number;
  observed: Record<string, { hex: string; lin: RGB }>;
} {
  const observed: Record<string, { hex: string; lin: RGB }> = {};
  for (const [k, lin] of obs) observed[k] = { hex: linToHex(lin), lin };
  return { app: 'p3c-recolor', version: 1, observed };
}
export const exportJSON = (): string => JSON.stringify(toJSON(), null, 2);

/** Replace/merge observations from JSON text. Returns number imported; throws on malformed input. */
export function importJSON(text: string, merge = true): number {
  const j = JSON.parse(text) as {
    observed?: Record<string, { lin?: unknown; hex?: string }>;
  };
  if (!j || typeof j.observed !== 'object' || !j.observed)
    throw new Error('Not a corrections file');
  let n = 0;
  const next = new Map(merge ? obs : []);
  for (const [k, v] of Object.entries(j.observed)) {
    if (!recipeFromKey(k)) continue;
    const lin = valid(v?.lin)
      ? v.lin
      : typeof v?.hex === 'string'
        ? hexToLin(v.hex)
        : null;
    if (!lin) continue;
    next.set(k, clamp01(lin));
    n++;
  }
  obs.clear();
  for (const [k, v] of next) obs.set(k, v);
  changed();
  return n;
}

/** Load persisted observations (safe without localStorage or with corrupt data). */
export function loadPersisted(): number {
  try {
    const s = storage();
    const t = s?.getItem(STORAGE_KEY);
    if (!t) return 0;
    const j = JSON.parse(t) as { observed?: Record<string, { lin?: unknown }> };
    let n = 0;
    for (const [k, v] of Object.entries(j.observed ?? {})) {
      if (valid(v?.lin) && recipeFromKey(k)) {
        obs.set(k, clamp01(v.lin));
        n++;
      }
    }
    if (n) changed();
    return n;
  } catch {
    return 0;
  }
}

setLabDeltaHook(labDelta);
// deltas are relative to the table prediction, so a recalibrated table invalidates the cache
subscribeTable(() => {
  deltaCache.clear();
  version++;
  for (const l of listeners) l();
});
loadPersisted();
