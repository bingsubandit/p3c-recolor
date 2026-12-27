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
  parseRecipeKey,
  setLabDeltaHook,
  subscribeTable,
} from './optimizer';
import { KEYS, ls, lsBlocked, reportStorageFailure } from './state/storage';
import type { FilamentSet, SetFilament } from './filaments';
import { filamentKey, identityOfLegacy } from './userState/identity';
import {
  activeSet,
  captureTicket,
  subscribeSetup,
  ticketValid,
  type RequestTicket,
} from './sets';
import type { Recipe } from './types';

export const STORAGE_KEY = KEYS.correctionsBySet;
export const LEGACY_KEY = KEYS.corrections;
export const QUARANTINE_KEY = KEYS.correctionsQuarantine;
export { recipeKey };

export type Observations = Record<string, RGB>;

// A correction belongs to materials, not to slot numbers: it is stored under the set's material bucket
// (the sorted material identities of the filaments) and a canonical recipe (material identity + ratio,
// sorted). The same materials in other slots keep their correction; other materials never see it.
type Part = [string, string]; // [material identity, ratio to 4 decimals]
interface Entry {
  lin: RGB;
  parts: Part[];
}
const store = new Map<string, Map<string, Entry>>(); // bucket -> canonical recipe -> entry
const deltaCache = new Map<string, Lab | undefined>();
const listeners = new Set<() => void>();
let version = 0;
let freshFor: FilamentSet | undefined;
let bucketCache = '';

/**
 * Identity of a filament in a correction: its filament key (brand, line, colour, material; hex and TD are attributes).
 * Corrections stored before that used the JSON of `[brand, name, hex, td, material]`; `idOfStored` reads both.
 */
const materialId = (f: SetFilament): string => filamentKey(identityOfLegacy(f));
const materialTuple = (f: SetFilament): unknown[] => [
  f.brand ?? null,
  f.name,
  f.hex.toLowerCase(),
  f.td ?? null,
  f.material ?? null,
];
/** A stored or file identity (an old tuple as JSON, or a filament key) as a filament key. */
const idOfStored = (id: string): string => {
  try {
    const t = JSON.parse(id) as unknown;
    if (Array.isArray(t) && typeof t[1] === 'string')
      return filamentKey(
        identityOfLegacy({
          ...(typeof t[0] === 'string' ? { brand: t[0] } : {}),
          name: t[1],
          ...(typeof t[4] === 'string' ? { material: t[4] } : {}),
        }),
      );
  } catch {
    /* already a key */
  }
  return id;
};
/** A stored bucket (the sorted identities of a set's filaments as JSON) with its identities as filament keys. */
const bucketOfStored = (b: string): string => {
  try {
    const l = JSON.parse(b) as unknown;
    if (Array.isArray(l) && l.every((x) => typeof x === 'string'))
      return JSON.stringify(l.map(idOfStored).sort());
  } catch {
    /* keep it as it is */
  }
  return b;
};
const bucketOf = (set: FilamentSet): string =>
  JSON.stringify(set.filaments.map(materialId).sort());
const slotOf = (f: SetFilament, set: FilamentSet): number =>
  f.slot ?? set.filaments.indexOf(f) + 1;
const filamentAt = (set: FilamentSet, slot: number) =>
  set.filaments.find((f, i) => (f.slot ?? i + 1) === slot);
const canonOf = (parts: Part[]): string =>
  JSON.stringify(
    [...parts].sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1)),
  );

function fresh(): void {
  const s = activeSet();
  if (s === freshFor) return;
  freshFor = s;
  bucketCache = bucketOf(s);
  deltaCache.clear();
}
/** Recipe key (slots) of the active set -> canonical material recipe; undefined when a slot has no filament. */
function canonFor(key: string): { canon: string; parts: Part[] } | undefined {
  fresh();
  const r = recipeFromKey(key);
  if (!r) return undefined;
  return canonForRecipe(r, activeSet());
}
function canonForRecipe(
  r: Recipe,
  set: FilamentSet,
): { canon: string; parts: Part[] } | undefined {
  const parts: Part[] = [];
  for (let i = 0; i < r.slots.length; i++) {
    const f = filamentAt(set, r.slots[i]);
    if (!f) return undefined;
    parts.push([materialId(f), r.ratios[i].toFixed(4)]);
  }
  return { canon: canonOf(parts), parts };
}
const activeMap = (): Map<string, Entry> | undefined => {
  fresh();
  return store.get(bucketCache);
};
/** Slot key of a canonical recipe in the active set (first free slot holding each material), if every material is present. */
function slotKeyOf(parts: Part[]): string | undefined {
  const set = activeSet();
  const used = new Set<number>();
  const pairs: [number, number][] = [];
  for (const [m, ratio] of parts) {
    const f = set.filaments.find(
      (x) => materialId(x) === m && !used.has(slotOf(x, set)),
    );
    if (!f) return undefined;
    used.add(slotOf(f, set));
    pairs.push([slotOf(f, set), Number(ratio)]);
  }
  pairs.sort((x, y) => x[0] - y[0]);
  return recipeKey({
    slots: pairs.map((x) => x[0]),
    ratios: pairs.map((x) => x[1]),
  });
}

/** A write failed: storage no longer holds this session's corrections, so it is not read again. */
let unsaved = false;
function persist(): void {
  try {
    const s = ls();
    if (!s) {
      if (lsBlocked()) reportStorageFailure();
      return;
    }
    const sets: Record<string, Record<string, Entry>> = {};
    for (const [b, m] of store) if (m.size) sets[b] = Object.fromEntries(m);
    if (!Object.keys(sets).length) s.removeItem(STORAGE_KEY);
    else s.setItem(STORAGE_KEY, JSON.stringify({ version: 2, sets }));
    unsaved = false;
  } catch {
    unsaved = true;
    // storage unavailable or full: corrections still work for this session; say so (the notice)
    reportStorageFailure();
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

/** A material recipe as `linkOf` names it: filament keys with their ratios. */
export const materialRecipe = (parts: [string, number][]): string =>
  canonOf(parts.map(([id, r]) => [id, r.toFixed(4)]));

/**
 * Give stored colours that are still `from` the value `to`, in every set's corrections (a swatch photo read again).
 * Returns the changes made, which undo in reverse.
 */
export function replaceValues(
  changes: readonly { recipe: string; from: RGB; to: RGB }[],
): { recipe: string; from: RGB; to: RGB }[] {
  refresh();
  const done: { recipe: string; from: RGB; to: RGB }[] = [];
  for (const c of changes)
    for (const m of store.values()) {
      const e = m.get(c.recipe);
      if (!e || !e.lin.every((v, i) => v === c.from[i])) continue;
      const to = clamp01(c.to);
      if (to.every((v, i) => v === e.lin[i])) continue;
      m.set(c.recipe, { ...e, lin: to });
      done.push({ recipe: c.recipe, from: c.from, to });
    }
  if (done.length) changed();
  return done;
}

export const getVersion = (): number => version;
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const entryOf = (key: string): Entry | undefined => {
  const c = canonFor(key);
  return c ? activeMap()?.get(c.canon) : undefined;
};
/** The stored correction of a recipe: its material recipe and colour (what a swatch record is linked by). */
export function linkOf(key: string): { recipe: string; lin: RGB } | undefined {
  const c = canonFor(key);
  const e = c && activeMap()?.get(c.canon);
  return e && { recipe: c.canon, lin: e.lin };
}
/**
 * Whether the stored corrections `text` (KEYS.correctionsBySet, of any set) still have one of these colours.
 * Text that cannot be read counts as having them.
 */
export function holdsAny(
  text: string | null | undefined,
  links: readonly { recipe: string; lin: RGB }[],
): boolean {
  if (!text) return false;
  try {
    const j = JSON.parse(text) as {
      sets?: Record<string, Record<string, Entry>>;
    };
    return Object.values(j.sets ?? {}).some((m) =>
      Object.values(m).some((e) => {
        const recipe = canonOf(
          e.parts.map(([id, r]) => [idOfStored(id), r] as Part),
        );
        return links.some(
          (l) => l.recipe === recipe && l.lin.every((v, i) => v === e.lin[i]),
        );
      }),
    );
  } catch {
    return true;
  }
}
export const getObserved = (key: string): RGB | undefined => entryOf(key)?.lin;
export const isCorrected = (key: string): boolean => !!entryOf(key);
export const count = (): number => activeMap()?.size ?? 0;

function put(bucket: string, canon: string, e: Entry): void {
  let m = store.get(bucket);
  if (!m) store.set(bucket, (m = new Map()));
  m.set(canon, e);
}

/**
 * Origin of a measurement: the active set's materials and a request ticket. Pass it to
 * setFromMeasurement so a result that arrives after the set changed is refused instead of landing on
 * another set.
 */
export const captureTarget = (): { bucket: string; ticket: RequestTicket } => {
  fresh();
  return { bucket: bucketCache, ticket: captureTicket() };
};

export function setObserved(key: string, lin: RGB): void {
  refresh();
  const c = valid(lin) ? canonFor(key) : undefined;
  if (!c) return;
  put(bucketCache, c.canon, { lin: clamp01(lin), parts: c.parts });
  changed();
}
export function setObservedHex(key: string, hex: string): void {
  setObserved(key, hexToLin(hex));
}
export function reset(key: string): void {
  refresh();
  const c = canonFor(key);
  if (c && activeMap()?.delete(c.canon)) changed();
}
export function clearAll(): void {
  refresh();
  const m = activeMap();
  if (m?.size) {
    m.clear();
    changed();
  }
}

/**
 * Hook point for a later photo-measurement feature: feed the measured linear-light sRGB color of a
 * printed recipe (key from recipeKey()).
 */
export function setFromMeasurement(
  recipeKey: string,
  lin: RGB,
  target?: { bucket: string; ticket: RequestTicket },
): boolean {
  fresh();
  if (target && (target.bucket !== bucketCache || !ticketValid(target.ticket)))
    return false;
  setObserved(recipeKey, lin);
  return true;
}

/** Lab delta (observed - predicted at 90 deg) for a recipe key; undefined if not corrected. */
export function labDelta(key: string): Lab | undefined {
  if (!count()) return undefined;
  if (deltaCache.has(key)) return deltaCache.get(key);
  let d: Lab | undefined;
  const o = entryOf(key)?.lin;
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
  /** material identities in slot order of the set the file was made on */
  materials: unknown[];
  observed: Record<string, { hex: string; lin: RGB }>;
} {
  fresh();
  const set = activeSet();
  const observed: Record<string, { hex: string; lin: RGB }> = {};
  for (const e of activeMap()?.values() ?? []) {
    const k = slotKeyOf(e.parts);
    if (k) observed[k] = { hex: linToHex(e.lin), lin: e.lin };
  }
  const materials = [...set.filaments]
    .sort((x, y) => slotOf(x, set) - slotOf(y, set))
    .map(materialTuple);
  return { app: 'p3c-recolor', version: 2, materials, observed };
}
export const exportJSON = (): string => JSON.stringify(toJSON(), null, 2);

let skipped = 0;
/** Corrections of the last importJSON that were for materials the active set does not have. */
export const lastImportSkipped = (): number => skipped;

/**
 * Replace/merge observations from JSON text into the ACTIVE set. A file that names its materials is mapped
 * by material (slot order may differ); entries using a material this set lacks are skipped (see
 * lastImportSkipped). A file without materials (older export) is read against the active set's slots: the
 * user chose to import it here. Returns number imported; throws on malformed input.
 */
export function importJSON(text: string, merge = true): number {
  const j = JSON.parse(text) as {
    materials?: unknown;
    observed?: Record<string, { lin?: unknown; hex?: string }>;
  };
  if (!j || typeof j.observed !== 'object' || !j.observed)
    throw new Error('Not a corrections file');
  refresh();
  fresh();
  const set = activeSet();
  const fileMats = Array.isArray(j.materials)
    ? (j.materials as unknown[]).map((m) =>
        idOfStored(Array.isArray(m) ? JSON.stringify(m) : String(m)),
      )
    : undefined;
  const have = set.filaments.map(materialId);
  let n = 0;
  skipped = 0;
  const next = new Map<string, Entry>(merge ? (activeMap() ?? []) : []);
  for (const [k, v] of Object.entries(j.observed)) {
    const lin = valid(v?.lin)
      ? v.lin
      : typeof v?.hex === 'string'
        ? hexToLin(v.hex)
        : null;
    const r = parseRecipeKey(k);
    if (!lin || !r) continue;
    let c: { canon: string; parts: Part[] } | undefined;
    if (fileMats) {
      const mids = r.slots.map((sl) => fileMats[sl - 1]);
      if (mids.some((m) => m === undefined)) continue;
      if (mids.some((m) => !have.includes(m))) {
        skipped++;
        continue;
      }
      const parts = mids.map((m, i) => [m, r.ratios[i].toFixed(4)] as Part);
      c = { canon: canonOf(parts), parts };
    } else c = canonForRecipe(r, set);
    const sk = c && slotKeyOf(c.parts);
    if (!c || !sk || !recipeFromKey(sk)) continue;
    next.set(c.canon, { lin: clamp01(lin), parts: c.parts });
    n++;
  }
  store.set(bucketCache, next);
  changed();
  return n;
}

// ---- legacy data and quarantine ----------------------------------------------------------------------
// Corrections stored before they were tied to filaments (KEYS.corrections, slot numbers only) say nothing
// about which set they were recorded for, so they are never applied by guesswork. They are moved, not
// deleted, to KEYS.correctionsQuarantine; the user attaches them to the current set or discards them.
let quarantine: Record<string, RGB> = {};
const readQuarantine = (): Record<string, RGB> => {
  try {
    const t = ls()?.getItem(QUARANTINE_KEY);
    const j = t ? (JSON.parse(t) as { observed?: Record<string, RGB> }) : null;
    const out: Record<string, RGB> = {};
    for (const [k, v] of Object.entries(j?.observed ?? {}))
      if (valid(v) && parseRecipeKey(k)) out[k] = v;
    return out;
  } catch {
    return {};
  }
};
const writeQuarantine = (): void => {
  try {
    const s = ls();
    if (!s) return;
    if (Object.keys(quarantine).length)
      s.setItem(
        QUARANTINE_KEY,
        JSON.stringify({ version: 1, observed: quarantine }),
      );
    else s.removeItem(QUARANTINE_KEY);
  } catch {
    /* storage unavailable */
  }
};
/** Number of corrections on hold because their filament set is unknown. */
export const quarantineCount = (): number => Object.keys(quarantine).length;
/** Attach the held corrections to the ACTIVE set (reading their slot numbers against it). Returns how many. */
export function attachQuarantine(): number {
  refresh();
  fresh();
  let n = 0;
  for (const [k, lin] of Object.entries(quarantine)) {
    const r = parseRecipeKey(k);
    const c = r && canonForRecipe(r, activeSet());
    if (!c) continue;
    put(bucketCache, c.canon, { lin: clamp01(lin), parts: c.parts });
    n++;
  }
  quarantine = {};
  writeQuarantine();
  changed();
  return n;
}
export function discardQuarantine(): void {
  quarantine = {};
  writeQuarantine();
  version++;
  for (const l of listeners) l();
}

/** Replace the observations in memory with the stored ones (the newest of every tab). Returns how many. */
function read(): number {
  store.clear();
  deltaCache.clear();
  let n = 0;
  try {
    const s = ls();
    const t = s?.getItem(STORAGE_KEY);
    const j = t
      ? (JSON.parse(t) as { sets?: Record<string, Record<string, Entry>> })
      : null;
    for (const [b, m] of Object.entries(j?.sets ?? {})) {
      for (const e of Object.values(m ?? {})) {
        if (valid(e?.lin) && Array.isArray(e.parts)) {
          const parts = e.parts.map(([id, r]) => [idOfStored(id), r] as Part);
          put(bucketOfStored(b), canonOf(parts), {
            lin: clamp01(e.lin),
            parts,
          });
          n++;
        }
      }
    }
  } catch {
    /* corrupt: start empty */
  }
  quarantine = readQuarantine();
  return n;
}
/** Before a change: it goes into what is stored now, not into what this tab read earlier. */
function refresh(): void {
  if (ls() && !unsaved) read();
}
/** Another tab wrote to storage under `key` (null: it cleared everything). */
export function syncFromOtherTab(key: string | null): void {
  if (key !== null && key !== STORAGE_KEY && key !== QUARANTINE_KEY) return;
  refresh();
  version++;
  for (const l of listeners) l();
}

/** Load persisted observations (safe without localStorage or with corrupt data); legacy ones go on hold. */
export function loadPersisted(): number {
  freshFor = undefined;
  const n = read();
  try {
    const s = ls();
    const t = s?.getItem(LEGACY_KEY);
    if (s && t) {
      const j = JSON.parse(t) as {
        observed?: Record<string, { lin?: unknown }>;
      };
      for (const [k, v] of Object.entries(j.observed ?? {}))
        if (valid(v?.lin) && parseRecipeKey(k)) quarantine[k] = clamp01(v.lin);
      writeQuarantine();
      if (s.getItem(QUARANTINE_KEY) || !Object.keys(quarantine).length)
        s.removeItem(LEGACY_KEY);
    }
  } catch {
    /* corrupt legacy data: leave it where it is */
  }
  if (n) changed();
  return n;
}

setLabDeltaHook(labDelta);
// deltas are relative to the table prediction, so a recalibrated table invalidates the cache
subscribeSetup(() => {
  // another set (or edited materials) is active: its corrections, not the previous set's
  if (bucketOf(activeSet()) === bucketCache && freshFor) return;
  freshFor = undefined;
  fresh();
  version++;
  for (const l of listeners) l();
});
subscribeTable(() => {
  deltaCache.clear();
  version++;
  for (const l of listeners) l();
});
loadPersisted();
