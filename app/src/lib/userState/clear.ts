// Clearing the setup, and putting it back. Everything that goes is first copied, byte for byte, into its own
// IndexedDB record and read back. A marker says while records are being changed, so that a tab closed half way is
// repaired at the next start (`recover`): a half-done clear is undone, a half-done restore is finished.
//
//   clear:    copy to the spare slot, verify -> marker {clear, from: copy} -> remove, one record at a time -> the
//             copy becomes the backup
//   restore:  (keep what is here now, if the user has anything, in the spare slot) -> marker {restore, from: backup}
//             -> write the backup's records, remove the others -> the kept copy becomes the backup
import { readingsForSave } from '../calibration/readings';
import { DEFAULT_SET_ID } from '../filaments';
import { P3C_ID } from '../printers';
import {
  KEYS,
  forgetUnsavedTable,
  hasIdb,
  idbOp,
  idbWrite,
  ls,
  lsMem,
  lsRemove,
} from '../state/storage';
import { withDataLock } from './lock';
import { migrateLegacy } from './migrate';

const META = 'p3c-recolor.cleared-setup.v1';
type Slot = 'a' | 'b';
const slotKey = (s: Slot) => `${META}.${s}`;
const other = (s: Slot): Slot => (s === 'a' ? 'b' : 'a');

/** The stored text of every record of the setup, by where it was. */
export interface Snapshot {
  at: string;
  ls: Record<string, string>;
  idb: Record<string, string>;
  /** the readings here include ones the browser never stored */
  unsavedReadings?: true;
}

interface Meta {
  /** where the backup is; absent = there is none */
  slot?: Slot;
  pending?: { op: 'clear' | 'restore'; from: Slot };
}

export class ClearError extends Error {
  reason: 'no-copy' | 'changed' | 'failed';
  constructor(reason: ClearError['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}

/** What an empty setup is stored as: written, not removed, so that other tabs take the deletions in. */
const EMPTY_SETUP = JSON.stringify({
  printers: [],
  sets: [],
  printerId: P3C_ID,
  setId: DEFAULT_SET_ID,
});

/** localStorage records, in the order a clear removes them; the calibration slots go before these. */
const LS_KEYS = [
  KEYS.library,
  KEYS.corrections,
  KEYS.correctionsBySet,
  KEYS.correctionsQuarantine,
  KEYS.printedCards,
  KEYS.printedSwatches,
  KEYS.savedFile,
  KEYS.setup,
] as const;
/** Rewritten by the app from the other records, so never compared. */
const DERIVED: string[] = [KEYS.userState, KEYS.savedFile];

const isSlotKey = (k: string) =>
  k === KEYS.calibration || k.startsWith(KEYS.calibrationSetPrefix);

async function idbRead(key: string): Promise<string | undefined> {
  const v = await idbOp('kv', 'readonly', (s) => s.get(key));
  return typeof v === 'string' ? v : undefined;
}

/** Every calibration slot either storage may hold, also ones held in memory only. */
async function slotKeys(): Promise<string[]> {
  const out = new Set<string>([KEYS.calibration]);
  const s = ls();
  for (let i = 0; s && i < s.length; i++) {
    const k = s.key(i);
    if (k && isSlotKey(k)) out.add(k);
  }
  if (hasIdb())
    for (const k of await idbOp('kv', 'readonly', (st) => st.getAllKeys()))
      if (typeof k === 'string' && isSlotKey(k)) out.add(k);
  for (const k of [KEYS.setup, KEYS.library]) {
    const j = JSON.parse(lsMem()?.getItem(k) ?? 'null') as {
      sets?: { id?: unknown }[] | Record<string, unknown>;
    } | null;
    const ids = Array.isArray(j?.sets)
      ? j.sets.map((x) => x.id)
      : Object.keys(j?.sets ?? {});
    for (const id of ids)
      if (typeof id === 'string') out.add(KEYS.calibrationSetPrefix + id);
  }
  return [...out];
}

/** Read every record. Throws when one cannot be read: a copy that misses something is no copy. */
export async function snapshot(now = new Date()): Promise<Snapshot> {
  const out: Snapshot = { at: now.toISOString(), ls: {}, idb: {} };
  const mem = lsMem();
  const slots = await slotKeys();
  for (const k of [KEYS.userState, ...slots, ...LS_KEYS]) {
    const t = mem?.getItem(k);
    if (t !== null && t !== undefined) out.ls[k] = t;
  }
  if (hasIdb()) {
    for (const k of slots) {
      const t = await idbRead(k);
      if (t !== undefined) out.idb[k] = t;
    }
    const stored = await idbRead(KEYS.readings);
    // with the readings the browser refused to store
    const all = (await readingsForSave()) ?? stored;
    if (all !== undefined) out.idb[KEYS.readings] = all;
    if (all !== stored) out.unsavedReadings = true;
  }
  return out;
}

export interface Inventory {
  sets: number;
  /** filaments with a calibration */
  calibrations: number;
  corrections: number;
  addedPrinters: number;
  cards: number;
  swatches: number;
  /** calibrations taken out of use and kept: forgotten or older ones */
  kept: boolean;
  /** catalogue model chosen instead of the P3C */
  printerModel?: string;
  /** colours of the sets' spools */
  spools: string[];
}

export function inventory(s: Snapshot): Inventory {
  const texts = { ...s.ls, ...s.idb };
  const { state } = migrateLegacy(texts, s.at);
  const sets = state.loadouts.filter((l) => l.id !== DEFAULT_SET_ID);
  const json = <T>(k: string): T | null => {
    try {
      return JSON.parse(texts[k] ?? 'null') as T | null;
    } catch {
      return null;
    }
  };
  const lib = json<{
    history?: { entries?: object };
    quarantine?: { entries?: object };
  }>(KEYS.library);
  const setup = json<{
    printers?: { id?: string; modelId?: string; template?: unknown }[];
    printerId?: string;
  }>(KEYS.setup);
  const chosen = setup?.printers?.find((p) => p.id === setup.printerId);
  const hexOf = new Map(state.filaments.map((f) => [f.key, f.hex]));
  return {
    sets: sets.length,
    calibrations: new Set(
      state.calibrations.flatMap((c) => c.filaments.map((f) => f.key)),
    ).size,
    corrections: state.corrections?.length ?? 0,
    addedPrinters: setup?.printers?.filter((p) => p.template).length ?? 0,
    cards: state.printedCards?.length ?? 0,
    swatches: state.printedSwatches?.length ?? 0,
    kept: [lib?.history, lib?.quarantine].some(
      (x) => Object.keys(x?.entries ?? {}).length > 0,
    ),
    ...(chosen?.modelId && chosen.modelId !== 'bambu-p3c'
      ? { printerModel: chosen.modelId }
      : {}),
    spools: [
      ...new Set(
        sets.flatMap((l) => l.heads).flatMap((k) => hexOf.get(k ?? '') ?? []),
      ),
    ],
  };
}

/** Whether there is anything of the user's: clearing nothing must not replace an earlier backup. */
export function hasUserData(s: Snapshot): boolean {
  const records = Object.keys({ ...s.ls, ...s.idb }).filter(
    (k) => k !== KEYS.setup && !DERIVED.includes(k),
  );
  if (records.length) return true;
  const setup = s.ls[KEYS.setup];
  return !!setup && !sameEmptySetup(setup);
}
function sameEmptySetup(text: string): boolean {
  try {
    const j = JSON.parse(text) as {
      printers?: unknown[];
      sets?: unknown[];
    };
    return !j.printers?.length && !j.sets?.length;
  } catch {
    return false;
  }
}

/** Whether two snapshots hold the same records (derived ones aside). */
export function sameRecords(a: Snapshot, b: Snapshot): boolean {
  const of = (s: Snapshot) =>
    JSON.stringify(
      [s.ls, s.idb].map((r) =>
        Object.entries(r)
          .filter(([k]) => !DERIVED.includes(k))
          .sort(([x], [y]) => (x < y ? -1 : 1)),
      ),
    );
  return of(a) === of(b);
}

// ---- the backup record --------------------------------------------------------------------------------------

async function readMeta(): Promise<Meta> {
  if (!hasIdb()) return {};
  try {
    return JSON.parse((await idbRead(META)) ?? '{}') as Meta;
  } catch {
    return {};
  }
}

async function writeMeta(m: Meta): Promise<boolean> {
  return hasIdb() && (await idbWrite('kv', META, JSON.stringify(m)));
}

async function readSlot(s: Slot): Promise<Snapshot | null> {
  if (!hasIdb()) return null;
  try {
    const t = await idbRead(slotKey(s));
    const j = t ? (JSON.parse(t) as Snapshot) : null;
    return j?.ls && j.idb ? j : null;
  } catch {
    return null;
  }
}

/** Store a copy and read it back; false unless what is stored is exactly what was given. */
async function writeSlot(s: Slot, snap: Snapshot): Promise<boolean> {
  if (!hasIdb()) return false;
  const text = JSON.stringify(snap);
  if (!(await idbWrite('kv', slotKey(s), text))) return false;
  try {
    return (await idbRead(slotKey(s))) === text;
  } catch {
    return false;
  }
}

/** The copy of the setup cleared last, if the browser still has it. */
export async function backup(): Promise<Snapshot | null> {
  const m = await readMeta();
  return m.slot ? readSlot(m.slot) : null;
}

/**
 * Whether a copy of what is here now can be stored (it is written to the spare slot, which nothing points at).
 */
export async function canCopy(): Promise<boolean> {
  return withDataLock(async () => {
    try {
      const m = await readMeta();
      return await writeSlot(m.slot ? other(m.slot) : 'a', await snapshot());
    } catch {
      return false;
    }
  });
}

// ---- changing the records -----------------------------------------------------------------------------------

/** Write one record; throws when the browser did not take it. */
async function put(
  where: 'ls' | 'idb',
  key: string,
  text: string,
): Promise<void> {
  const ok =
    where === 'ls'
      ? lsMem()?.setItem(key, text)
      : await idbWrite('kv', key, text);
  if (!ok) throw new ClearError('failed', `${key} could not be written`);
}

async function drop(where: 'ls' | 'idb', key: string): Promise<void> {
  if (where === 'ls') lsRemove(key);
  else await idbOp('kv', 'readwrite', (s) => s.delete(key));
}

const read = async (where: 'ls' | 'idb', key: string) =>
  where === 'ls' ? (lsMem()?.getItem(key) ?? undefined) : await idbRead(key);

/** Every record a clear removes, in order: the derived state first, the setup (what refers to the rest) last. */
function order(snap: Snapshot): ['ls' | 'idb', string][] {
  const slots = Object.keys(snap.ls).filter(isSlotKey);
  return [
    ['ls', KEYS.userState],
    ...slots.map((k): ['ls', string] => ['ls', k]),
    ...Object.keys(snap.idb).map((k): ['idb', string] => ['idb', k]),
    ...LS_KEYS.map((k): ['ls', string] => ['ls', k]),
  ];
}

/**
 * Remove what `snap` holds, leaving an empty setup. A record that is no longer what was copied (another tab wrote
 * it) stops the clear.
 */
async function remove(snap: Snapshot): Promise<void> {
  for (const [where, key] of order(snap)) {
    const was = snap[where][key];
    // readings held in memory are part of the copy but not of what is stored
    if (
      !(key === KEYS.readings && snap.unsavedReadings) &&
      !DERIVED.includes(key)
    ) {
      const now = await read(where, key);
      if (now !== was)
        throw new ClearError('changed', `${key} changed meanwhile`);
    }
    if (key === KEYS.setup) await put('ls', key, EMPTY_SETUP);
    else await drop(where, key);
    if (where === 'ls') forgetUnsavedTable(key);
  }
  for (const [where, key] of order(snap)) {
    const left = await read(where, key);
    if (left !== undefined && !(key === KEYS.setup && left === EMPTY_SETUP))
      throw new ClearError('failed', `${key} could not be removed`);
  }
}

/** Put back the records of `snap` that are gone; what is there stays. */
async function fill(snap: Snapshot): Promise<void> {
  for (const [where, key, text] of records(snap)) {
    const now = await read(where, key);
    if (now === undefined || (key === KEYS.setup && now === EMPTY_SETUP))
      await put(where, key, text);
  }
  if (
    !(KEYS.setup in snap.ls) &&
    (await read('ls', KEYS.setup)) === EMPTY_SETUP
  )
    await drop('ls', KEYS.setup);
}

const records = (snap: Snapshot) =>
  (['ls', 'idb'] as const).flatMap((where) =>
    Object.entries(snap[where]).map(([key, text]) =>
      [where, key, text] as const,
    ),
  );

/** Make the stored records exactly those of `snap`. */
async function replace(snap: Snapshot): Promise<void> {
  for (const [where, key, text] of records(snap)) await put(where, key, text);
  const now = await snapshot();
  for (const where of ['ls', 'idb'] as const)
    for (const key of Object.keys(now[where]))
      if (!(key in snap[where]) && key !== KEYS.userState)
        await drop(where, key);
}

/** The copy of the session's last clear, for when the browser could not store one. */
let memory: Snapshot | null = null;

/**
 * Clear the setup. With `unsaved` the clear also goes ahead when no copy can be stored (the user has just saved the
 * file). Returns false when there was nothing to clear. On a failure the old state is left whole and it throws.
 */
export async function clearSetup({
  unsaved = false,
}: { unsaved?: boolean } = {}): Promise<boolean> {
  return withDataLock(async () => {
    const snap = await snapshot();
    if (!hasUserData(snap)) return false;
    const before = await readMeta();
    if (before.pending)
      throw new ClearError('failed', 'An earlier change is unfinished: reload');
    const spare = before.slot ? other(before.slot) : 'a';
    const copied =
      (await writeSlot(spare, snap)) &&
      (await writeMeta({
        ...before,
        pending: { op: 'clear', from: spare },
      }));
    if (!copied && !unsaved)
      throw new ClearError('no-copy', 'No copy could be stored');
    try {
      await remove(snap);
    } catch (e) {
      await fill(snap);
      if (copied) await writeMeta(before);
      throw e;
    }
    memory = snap;
    if (copied) {
      // should this fail, the marker stays and the next start puts everything back: nothing is lost
      await writeMeta({ slot: spare });
    }
    return true;
  });
}

/**
 * Put back the setup cleared last. What the user has made since is kept in its place, so that it can be brought
 * back the same way. Returns false when there is no backup.
 */
export async function restoreCleared(): Promise<boolean> {
  return withDataLock(async () => {
    const meta = await readMeta();
    const stored = meta.slot ? await readSlot(meta.slot) : null;
    const target = stored ?? memory;
    if (!target) return false;
    const now = await snapshot();
    if (stored && meta.slot) {
      const keep = hasUserData(now) ? other(meta.slot) : meta.slot;
      if (keep !== meta.slot && !(await writeSlot(keep, now)))
        throw new ClearError('no-copy', 'No copy could be stored');
      if (
        !(await writeMeta({
          slot: keep,
          pending: { op: 'restore', from: meta.slot },
        }))
      )
        throw new ClearError('no-copy', 'No copy could be stored');
      try {
        await replace(target);
      } catch (e) {
        await replace(now);
        await writeMeta(meta);
        throw e;
      }
      await writeMeta({ slot: keep });
    } else {
      if (hasUserData(now))
        throw new ClearError('no-copy', 'No copy could be stored');
      await replace(target);
    }
    memory = null;
    return true;
  });
}

/**
 * At the start of the app: finish or undo what a closed tab left half done. Returns whether anything was repaired.
 */
export async function recover(): Promise<boolean> {
  if (!hasIdb()) return false;
  return withDataLock(async () => {
    const meta = await readMeta();
    if (!meta.pending) return false;
    const snap = await readSlot(meta.pending.from);
    try {
      if (snap) await (meta.pending.op === 'clear' ? fill : replace)(snap);
    } catch {
      return false; // the marker stays: tried again at the next start
    }
    await writeMeta(meta.slot ? { slot: meta.slot } : {});
    return true;
  });
}
