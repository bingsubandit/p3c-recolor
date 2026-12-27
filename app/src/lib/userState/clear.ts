// Clearing the setup, and putting it back. Both run only while this is the one open tab of the app, and only with a
// copy of what is there now stored in IndexedDB and read back. A marker says while records are being changed; a
// change that did not finish (an error, a closed tab) is taken back from that copy.
//
//   clear:    copy what is here to the spare slot -> marker {was: copy} -> remove -> the copy becomes the backup
//   restore:  copy what is here to the spare slot -> marker {was: copy, target: backup} -> remove, write the
//             backup's records -> the copy becomes the backup
// The pictures of calibration photos (calibration/photos.ts) are not copied: they are large, and stay where they are
// until neither the readings here nor those of the backup name their block. A swatch record (calibration/swatchPhotos.ts)
// is copied like the readings; it and its pictures also go once no correction here or in the backup has its colours.
//
//   undone:   take out what was written of the target, put back what is gone of the copy; where the records then
//             differ, the copy becomes the backup and the copy of the other side is kept too
import { prunePictures } from '../calibration/photos';
import { dropPendingReadings, readingsForSave } from '../calibration/readings';
import { blocksOf } from '../calibration/swatchRecord';
import {
  keepSwatchReadings,
  swatchReadings,
  swatchReadingsOfText,
} from '../calibration/swatchPhotos';
import * as Corr from '../corrections';
import { isUntouchedDefault, SETUP_VERSION } from '../defaultSets';
import { DEFAULT_SET_ID, type FilamentSet } from '../filaments';
import { P3C_ID } from '../printers';
import { asOnlyTab, canSeeTabs } from '../state/tabs';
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
import { addFits } from '../calibration/records';
import { migrateToRecords } from '../calibration/recordsMigrate';
import { parseStore } from '../calibration/recordStore';

const META = 'p3c-recolor.cleared-setup.v1';
const SLOTS = ['a', 'b', 'c'] as const;
type Slot = (typeof SLOTS)[number];
const slotKey = (s: Slot) => `${META}.${s}`;

/** The stored text of every record of the setup, by where it was. */
export interface Snapshot {
  at: string;
  ls: Record<string, string>;
  idb: Record<string, string>;
  /** the readings here include ones the browser never stored */
  unsavedReadings?: true;
  /** of the backup: a second copy that differs from it, kept after a change that could not be taken back */
  also?: Snapshot;
}

interface Meta {
  /** where the backup is; absent = there is none */
  slot?: Slot;
  /** `Snapshot.also` */
  also?: Slot;
  /** a change under way: the copy of what was there, and for a restore the one being written */
  pending?: { was: Slot; target?: Slot };
}

export type ClearFailure =
  /** nothing was changed */
  | 'no-copy'
  | 'tabs'
  | 'changed'
  | 'failed'
  /** the setup changed meanwhile: the earlier one is in the backup */
  | 'kept'
  /** the records are half changed until a reload */
  | 'unfinished';

export class ClearError extends Error {
  reason: ClearFailure;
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
  v: SETUP_VERSION,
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
  KEYS.calibrations,
  KEYS.setup,
] as const;
/** Rewritten by the app from the other records, so never compared. */
const DERIVED: string[] = [KEYS.userState, KEYS.savedFile];

/** Every key of the app is in one of these two (with the calibration slots of the sets). */
export const CLEARED: readonly string[] = [
  KEYS.userState,
  KEYS.calibration,
  KEYS.calibrationSetPrefix,
  KEYS.calibrationTablePrefix,
  KEYS.readings,
  KEYS.swatchReadings,
  // removed by `prunePhotos` once the backup that could bring them back is replaced
  KEYS.photoPrefix,
  ...LS_KEYS,
];
export const KEPT: readonly string[] = [
  KEYS.session,
  KEYS.viewerLight,
  KEYS.defaults,
  KEYS.persistAsked,
  // computed values keyed by model content, nothing the user entered
  KEYS.slopeColumnsPrefix,
  KEYS.cachePrefix,
];

const isSlotKey = (k: string) =>
  k === KEYS.calibration ||
  k.startsWith(KEYS.calibrationSetPrefix) ||
  k.startsWith(KEYS.calibrationTablePrefix);

/** Copies of stored texts that could not be read (state/storage.ts keepDamaged). */
function damagedKeys(): string[] {
  const s = ls();
  const out: string[] = [];
  for (let i = 0; s && i < s.length; i++) {
    const k = s.key(i);
    if (k && isDamagedKey(k)) out.push(k);
  }
  return out;
}
const isDamagedKey = (k: string) =>
  [KEYS.calibrations, KEYS.setup].some((x) => k.startsWith(`${x}.damaged.`));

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
      // the swatch readings are copied like a slot: only where there are any
      if (typeof k === 'string' && (isSlotKey(k) || k === KEYS.swatchReadings))
        out.add(k);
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
  for (const k of [KEYS.userState, ...slots, ...damagedKeys(), ...LS_KEYS]) {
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
  /** sets of readings the calibrations were fitted to */
  readings: number;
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
  const json = <T>(k: string): T | null => {
    try {
      return JSON.parse(texts[k] ?? 'null') as T | null;
    } catch {
      return null;
    }
  };
  const stored = json<{ sets?: FilamentSet[] }>(KEYS.setup)?.sets ?? [];
  const untouched = !stored.some(
    (s) => s.id === DEFAULT_SET_ID && !isUntouchedDefault(s),
  );
  const sets = state.loadouts.filter(
    (l) => l.id !== DEFAULT_SET_ID || !untouched,
  );
  const lib = json<{
    history?: { entries?: object };
    quarantine?: { entries?: object };
  }>(KEYS.library);
  const was = parseStore(texts[KEYS.calibrations] ?? null).store;
  const added = migrateToRecords(texts, was.taken);
  const store = addFits(was, added.fits);
  const setup = json<{
    printers?: { id?: string; modelId?: string; template?: unknown }[];
    printerId?: string;
  }>(KEYS.setup);
  const chosen = setup?.printers?.find((p) => p.id === setup.printerId);
  const hexOf = new Map(state.filaments.map((f) => [f.key, f.hex]));
  return {
    sets: sets.length,
    calibrations: new Set(
      store.records.flatMap((r) => r.filaments.map((f) => f.key)),
    ).size,
    corrections: state.corrections?.length ?? 0,
    readings: json<{ blocks?: unknown[] }>(KEYS.readings)?.blocks?.length ?? 0,
    addedPrinters: setup?.printers?.filter((p) => p.template).length ?? 0,
    cards: state.printedCards?.length ?? 0,
    swatches: state.printedSwatches?.length ?? 0,
    kept:
      store.retired.length + (was.aside?.length ?? 0) + added.aside.length >
        0 ||
      // never migrated: what the earlier versions set aside
      (!texts[KEYS.calibrations] &&
        [lib?.history, lib?.quarantine].some(
          (x) => Object.keys(x?.entries ?? {}).length > 0,
        )),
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
    return (
      !j.printers?.length &&
      !j.sets?.some((s) => !isUntouchedDefault(s as FilamentSet))
    );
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

/** Throws when the record cannot be read: taking it for empty could overwrite the only copy. */
async function readMeta(): Promise<Meta> {
  const t = await idbRead(META);
  return t ? (JSON.parse(t) as Meta) : {};
}

async function writeMeta(m: Meta): Promise<boolean> {
  return await idbWrite('kv', META, JSON.stringify(m));
}

/** A slot nothing points at. */
const spare = (m: Meta): Slot =>
  SLOTS.find((s) => s !== m.slot && s !== m.also)!;

/** Whether a slot definitely holds no copy (a failed read throws). */
const absent = async (s: Slot) => (await idbRead(slotKey(s))) === undefined;

/** A stored copy; throws when it cannot be read. */
async function readSlot(s: Slot): Promise<Snapshot> {
  const t = await idbRead(slotKey(s));
  const j = t ? (JSON.parse(t) as Snapshot) : null;
  if (!j?.ls || !j.idb) throw new ClearError('unfinished', 'A copy is missing');
  return j;
}

/** Store a copy and read it back; false unless what is stored is exactly what was given. */
async function writeSlot(s: Slot, snap: Snapshot): Promise<boolean> {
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
  try {
    const m = await readMeta();
    if (!m.slot) return null;
    const snap = await readSlot(m.slot);
    return m.also ? { ...snap, also: await readSlot(m.also) } : snap;
  } catch {
    return null;
  }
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
  const slots = Object.keys(snap.ls).filter(
    (k) => isSlotKey(k) || isDamagedKey(k),
  );
  return [
    ['ls', KEYS.userState],
    ...slots.map((k): ['ls', string] => ['ls', k]),
    ...Object.keys(snap.idb).map((k): ['idb', string] => ['idb', k]),
    ...LS_KEYS.map((k): ['ls', string] => ['ls', k]),
  ];
}

const records = (snap: Snapshot) =>
  (['ls', 'idb'] as const).flatMap((where) =>
    Object.entries(snap[where]).map(([key, text]) =>
      [where, key, text] as const,
    ),
  );

/**
 * Remove what `snap` holds, leaving an empty setup. A record that is no longer what was copied stops it.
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
  // their text is in the copy
  dropPendingReadings();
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

/** The backup after a change was taken back: as before it, unless the records differ from those of before. */
function pointers({ slot, also, pending }: Meta, same: boolean): Meta {
  if (!same) return { slot: pending!.was, also: pending!.target ?? slot };
  return { ...(slot ? { slot } : {}), ...(also ? { also } : {}) };
}

/**
 * Take the change under way back. True when the records are then those of before; false when something written
 * since stands in their place (it stays, and the copy becomes the backup). Throws, leaving the
 * marker, unless every record of the copy was put back or has a newer one.
 */
async function takeBack(meta: Meta): Promise<boolean> {
  const { was: wasSlot, target: targetSlot } = meta.pending!;
  const was = await readSlot(wasSlot);
  if (targetSlot && !(await absent(targetSlot))) {
    const target = await readSlot(targetSlot);
    for (const [where, key, text] of records(target))
      if (was[where][key] !== text && (await read(where, key)) === text)
        await drop(where, key);
  }
  await fill(was);
  dropPendingReadings();
  const same = sameRecords(was, await snapshot());
  if (!(await writeMeta(pointers(meta, same))))
    throw new ClearError('unfinished', 'The marker could not be written');
  return same;
}

/** Copy what is here, change it, and take the change back if it does not finish. Returns the slot of the copy. */
async function change(
  meta: Meta,
  now: Snapshot,
  target?: { slot: Slot; snap: Snapshot },
): Promise<Slot> {
  const was = spare(meta);
  const pending = { was, ...(target ? { target: target.slot } : {}) };
  if (!(await writeSlot(was, now)) || !(await writeMeta({ ...meta, pending })))
    throw new ClearError('no-copy', 'No copy could be stored');
  try {
    await remove(now);
    if (target) {
      await fill(target.snap);
      if (!sameRecords(target.snap, await snapshot()))
        throw new ClearError('changed', 'The setup changed meanwhile');
    }
  } catch (e) {
    let same: boolean;
    try {
      same = await takeBack({ ...meta, pending });
    } catch {
      throw new ClearError('unfinished', (e as Error).message);
    }
    if (!same) throw new ClearError('kept', (e as Error).message);
    throw e;
  }
  return was;
}

/**
 * What became of a change left half done. `kept`: newer records stand in place of older ones, which are the backup;
 * `gone`: its copy no longer exists; `stuck`: it could not be taken back; `waiting`: another tab is open.
 */
export type Repair = 'none' | 'back' | 'kept' | 'gone' | 'stuck' | 'waiting';

async function repair(): Promise<Repair> {
  if (!hasIdb()) return 'none';
  try {
    const meta = await readMeta();
    if (!meta.pending) return 'none';
    if (await absent(meta.pending.was)) {
      const { pending: _, ...rest } = meta;
      return (await writeMeta(rest)) ? 'gone' : 'stuck';
    }
    return (await takeBack(meta)) ? 'back' : 'kept';
  } catch {
    return 'stuck'; // the marker stays: tried again
  }
}

/** Run a change of the records alone: the one open tab, nothing left half done, no write of our own under way. */
async function alone<T>(job: () => Promise<T>): Promise<T> {
  if (!hasIdb()) throw new ClearError('no-copy', 'No copy could be stored');
  const done = await asOnlyTab(() =>
    withDataLock(async () => {
      if ((await repair()) === 'stuck')
        throw new ClearError('unfinished', 'An earlier change is unfinished');
      return job();
    }),
  );
  if (!done) throw new ClearError('tabs', 'Another tab of the app is open');
  return done.value;
}

/** Whether the setup can be cleared now: only with a copy stored in this browser and no other tab open. */
export type Readiness = 'ok' | 'no-copy' | 'tabs' | 'unsupported';

export async function readiness(): Promise<Readiness> {
  if (!canSeeTabs()) return 'unsupported';
  try {
    return await alone(async () => {
      const meta = await readMeta();
      return (await writeSlot(spare(meta), await snapshot()))
        ? 'ok'
        : 'no-copy';
    });
  } catch (e) {
    return e instanceof ClearError && e.reason === 'tabs' ? 'tabs' : 'no-copy';
  }
}

/**
 * Delete for good the pictures that neither the setup nor its backup can use any more, and the swatch records whose
 * colours no correction has.
 */
async function prunePhotos(swatchOnly = false): Promise<void> {
  try {
    const meta = await readMeta();
    // a change left half done: `recover` decides first what is here
    if (meta.pending) return;
    const copies: Snapshot[] = [];
    for (const s of [meta.slot, meta.also])
      if (s !== undefined) copies.push(await readSlot(s));
    const keep = new Set<string>();
    for (const t of [
      await readingsForSave(),
      ...copies.map((c) => c.idb[KEYS.readings] ?? null),
    ]) {
      if (t === null) continue;
      const j = JSON.parse(t) as {
        blocks?: { id?: unknown; picturesOf?: unknown }[];
      };
      for (const b of j.blocks ?? []) {
        keep.add(String(b.id));
        // a recalculated block reads the pictures of the block it came from
        if (typeof b.picturesOf === 'string') keep.add(b.picturesOf);
      }
    }
    // without localStorage the corrections of this session are in memory only: nothing is judged
    if (ls()) {
      const text = lsMem()?.getItem(KEYS.correctionsBySet);
      await keepSwatchReadings((r) => Corr.holdsAny(text, r.applied));
    }
    for (const r of [
      ...(await swatchReadings()),
      ...copies.flatMap((c) =>
        swatchReadingsOfText(c.idb[KEYS.swatchReadings]),
      ),
    ])
      for (const b of blocksOf(r)) keep.add(b);
    await prunePictures(keep, swatchOnly);
  } catch {
    /* what cannot be read for certain deletes nothing */
  }
}

// a correction that was reset or replaced cannot be taken back: its photos go now, unless the backup holds it
Corr.subscribe(() => {
  if (!hasIdb()) return;
  void withDataLock(async () => {
    if ((await swatchReadings()).length) await prunePhotos(true);
  }).catch(() => {});
});

/** Clear the setup. False when there was nothing to clear; throws `ClearError`. */
export function clearSetup(): Promise<boolean> {
  return alone(async () => {
    const snap = await snapshot();
    if (!hasUserData(snap)) return false;
    const meta = await readMeta();
    const copy = await change(meta, snap);
    // should this fail, the marker stays and the next start puts everything back
    if (!(await writeMeta({ slot: copy })))
      throw new ClearError('unfinished', 'The marker could not be written');
    await prunePhotos();
    return true;
  });
}

/**
 * Put back the setup cleared last. What the user has made since is kept in its place, so that it can be brought
 * back the same way. False when there is no backup; throws `ClearError`.
 */
export function restoreCleared(): Promise<boolean> {
  return alone(async () => {
    const meta = await readMeta();
    if (!meta.slot) return false;
    const snap = await readSlot(meta.slot);
    const now = await snapshot();
    const copy = await change(meta, now, { slot: meta.slot, snap });
    const slot = hasUserData(now) ? copy : meta.slot;
    const also = meta.also;
    if (!(await writeMeta({ slot, ...(also ? { also } : {}) })))
      throw new ClearError('unfinished', 'The marker could not be written');
    await prunePhotos();
    return true;
  });
}

/** At the start of the app, before anything writes: take back what a closed tab left half done. */
export async function recover(): Promise<Repair> {
  if (!hasIdb()) return 'none';
  const pending = async () => {
    try {
      return !!(await readMeta()).pending;
    } catch {
      return false;
    }
  };
  if (!(await pending())) return 'none';
  const done = await asOnlyTab(() => withDataLock(repair));
  if (done) return done.value;
  // another tab starting at the same time may have done it meanwhile
  return (await pending()) ? 'waiting' : 'none';
}
