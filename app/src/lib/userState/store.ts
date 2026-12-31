// Reads what is stored (localStorage and the IndexedDB `kv` copies of big calibrations) into a UserState, and loads
// and saves the user state's own key.
import {
  KEYS,
  hasIdb,
  idbGet,
  lsMem,
  lsReadJSON,
  lsWriteJSON,
} from '../state/storage';
import { readingsForSave, readingsOfText } from '../calibration/readings';
import { toFileCalibrations } from '../calibration/recordFile';
import { readTable, withSlots } from '../calibration/recordStore';
import { slotKeyOf, type StoredTexts } from '../calibration/slotFits';
import { userStateOfTexts, type StoredState } from './stored';
import { parseUserState, type ParsedUserState, type UserState } from './schema';

const TEXT_KEYS = [
  KEYS.setup,
  KEYS.printedCards,
  KEYS.printedSwatches,
  KEYS.correctionsBySet,
  KEYS.viewerLight,
];

/** The stored text of every key, and of the calibration slot of every set the setup holds (also from IndexedDB). */
export async function readStoredTexts(): Promise<StoredTexts> {
  const texts: StoredTexts = {};
  const mem = lsMem();
  const take = (k: string) => {
    const t = mem?.getItem(k);
    if (t) texts[k] = t;
  };
  TEXT_KEYS.forEach(take);
  const setup = lsReadJSON(KEYS.setup) as { sets?: unknown } | null;
  const sets = Array.isArray(setup?.sets) ? setup.sets : [];
  const slots = (sets as ({ id?: unknown } | null)[]).flatMap((s) =>
    typeof s?.id === 'string' ? [slotKeyOf(s.id)] : [],
  );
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

/** The user state of everything stored now (reads only): the calibrations from the one store. */
export async function buildUserState(
  now: Date = new Date(),
): Promise<StoredState> {
  const texts = await readStoredTexts();
  const read = userStateOfTexts(texts, now.toISOString());
  const { store, tableTexts } = withSlots(texts);
  for (const { id } of store.tables)
    tableTexts[id] ??= (await readTable(id)) ?? '';
  return {
    ...read,
    state: {
      ...read.state,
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
