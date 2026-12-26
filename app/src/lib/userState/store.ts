// Reads the legacy keys (localStorage and the IndexedDB `kv` copies of big calibrations) into a UserState, and
// loads and saves the user state's own key. Nothing here is called by the app yet and nothing legacy is changed.
import {
  KEYS,
  hasIdb,
  idbGet,
  ls,
  lsMem,
  lsReadJSON,
  lsWriteJSON,
} from '../state/storage';
import { readingsForSave, readingsOfText } from '../calibration/readings';
import { toFileCalibrations } from '../calibration/recordFile';
import { readTable, withLegacy } from '../calibration/recordStore';
import { migrateLegacy, type LegacyTexts, type Migration } from './migrate';
import { parseUserState, type ParsedUserState, type UserState } from './schema';

const LEGACY_KEYS = [
  KEYS.setup,
  KEYS.library,
  KEYS.printedCards,
  KEYS.printedSwatches,
  KEYS.corrections,
  KEYS.correctionsBySet,
  KEYS.correctionsQuarantine,
  KEYS.viewerLight,
];

/** localStorage keys of every per-set calibration slot. */
function setSlotKeys(): string[] {
  const s = ls();
  const out: string[] = [];
  try {
    for (let i = 0; s && i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(KEYS.calibrationSetPrefix)) out.push(k);
    }
  } catch {
    /* blocked */
  }
  return out;
}

/** The stored text of every legacy key; calibration slots that moved to IndexedDB are read from there. */
export async function readLegacyTexts(): Promise<LegacyTexts> {
  const texts: LegacyTexts = {};
  const mem = lsMem();
  const take = (k: string) => {
    const t = mem?.getItem(k);
    if (t) texts[k] = t;
  };
  LEGACY_KEYS.forEach(take);
  // only for telling whether this browser used the old built-in set (defaultSets.ts)
  take(KEYS.session);
  take(KEYS.defaults);
  const slots = new Set([KEYS.calibration, ...setSlotKeys()]);
  // a set's slot may exist only in IndexedDB: the sets named by the setup and the library say which to look for
  const setup = lsReadJSON(KEYS.setup) as { sets?: unknown } | null;
  const lib = lsReadJSON(KEYS.library) as {
    sets?: Record<string, unknown>;
  } | null;
  const sets = Array.isArray(setup?.sets) ? setup.sets : [];
  for (const s of sets as ({ id?: unknown } | null)[])
    if (typeof s?.id === 'string') slots.add(KEYS.calibrationSetPrefix + s.id);
  for (const id of Object.keys(lib?.sets ?? {}))
    slots.add(KEYS.calibrationSetPrefix + id);
  for (const k of slots) {
    take(k);
    if (texts[k] === undefined && hasIdb()) {
      const t = await idbGet<string>('kv', k);
      if (typeof t === 'string') texts[k] = t;
    }
  }
  const readings = await readingsForSave();
  if (readings) texts[KEYS.readings] = readings;
  return texts;
}

/**
 * Build the user state from everything stored now (reads only): the calibrations from the one store, with what the
 * legacy keys would add to it, everything else from the legacy keys.
 */
export async function buildUserStateFromLegacy(
  now: Date = new Date(),
): Promise<Migration> {
  const texts = await readLegacyTexts();
  const m = migrateLegacy(texts, now.toISOString());
  const { store, tableTexts } = withLegacy(texts);
  for (const { id } of store.tables)
    tableTexts[id] ??= (await readTable(id)) ?? '';
  const {
    retired: _r,
    aliases: _a,
    supersededReadings: _s,
    tables: _t,
    ...state
  } = m.state;
  return {
    ...m,
    state: {
      ...state,
      ...toFileCalibrations(
        store,
        tableTexts,
        readingsOfText(texts[KEYS.readings]),
      ),
    },
  };
}

/** The stored user state, or null when none is stored or it is not readable. */
export function loadUserState(): ParsedUserState {
  return parseUserState(lsReadJSON(KEYS.userState));
}

/** Store the user state; false when it could only be kept in memory. */
export const saveUserState = (state: UserState): boolean =>
  lsWriteJSON(KEYS.userState, state);
