// The app's use of the stored user state (`p3c-recolor.user-state.v1`): it is written whenever the setup, a
// calibration or a correction changes, and read back when this browser has none of the older keys.
import * as Cal from '../calibration/store';
import * as Corr from '../corrections';
import { DEFAULT_SET_ID } from '../filaments';
import { P3C_ID } from '../printers';
import { dropPendingReadings } from '../calibration/readings';
import { reloadStoredSetup, subscribeSetup, syncFromOtherTab } from '../sets';
import { KEYS, lsWriteJSON } from '../state/storage';
import * as File from './fileStatus';
import { withDataLock } from './lock';
import { applyImport, planImport } from './file';
import type { UserState } from './schema';
import {
  buildUserStateFromLegacy,
  loadUserState,
  readLegacyTexts,
  saveUserState,
} from './store';

/**
 * The stored copy leaves out the baked tables (a cache of the fits, which would double the size of the stored data)
 * and the readings (they have their own store). An exported file keeps both.
 */
const withoutTables = ({
  supersededReadings: _s,
  ...s
}: UserState): UserState => ({
  ...s,
  calibrations: s.calibrations.map(
    ({ legacyTable: _t, readings: _r, ...r }) => r,
  ),
});

/** Write the current user state to its own key. */
export const writeUserState = (): Promise<boolean> =>
  withDataLock(async () => {
    const { state } = await buildUserStateFromLegacy();
    return saveUserState(withoutTables(state));
  });

/**
 * Read everything again after the records were cleared or put back. With `here` it was this tab that did it, and it
 * takes the stored active printer and set; other tabs are told to do the same, keeping their own choice.
 */
export async function reloadStores(here: boolean): Promise<void> {
  dropPendingReadings();
  Corr.loadPersisted();
  Corr.syncFromOtherTab(null);
  File.changed();
  if (here) lsWriteJSON(KEYS.clearedAt, `${Date.now()} ${Math.random()}`);
  await reloadStoredSetup(here);
}

/**
 * Keep the stored user state in step with the setup, the calibrations and the corrections (debounced, the latest
 * wins). Returns the function that stops it.
 */
export function startUserStateMirror(delayMs = 1500): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<unknown> = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      running = running.then(writeUserState, writeUserState);
    }, delayMs);
  };
  const offs = [
    subscribeSetup(schedule),
    Cal.subscribe(schedule),
    Corr.subscribe(schedule),
  ];
  schedule();
  return () => {
    clearTimeout(timer);
    offs.forEach((o) => o());
  };
}

/**
 * Show what other tabs of the app store (the browser's `storage` event, which a tab does not get for its own writes).
 * Returns the function that stops it.
 */
export function followOtherTabs(onReloaded?: () => void): () => void {
  const on = (e: StorageEvent) => {
    if (e.key === KEYS.clearedAt) {
      void reloadStores(false).then(onReloaded);
      return;
    }
    Corr.syncFromOtherTab(e.key);
    void syncFromOtherTab(e.key, e.newValue);
  };
  addEventListener('storage', on);
  return () => removeEventListener('storage', on);
}

/**
 * A browser that has a stored user state but none of the older keys (they were removed, or this is a later version
 * that no longer writes them) gets its setup back from it. Returns whether it did.
 */
export async function hydrateFromStoredUserState(): Promise<boolean> {
  const stored = loadUserState().state;
  if (!stored) return false;
  const texts = await readLegacyTexts();
  const legacy = Object.keys(texts).filter(
    (k) =>
      k === KEYS.setup ||
      k === KEYS.library ||
      k === KEYS.calibration ||
      k.startsWith(KEYS.calibrationSetPrefix),
  );
  if (legacy.length) return false;
  const something =
    stored.printers.some((p) => p.id !== P3C_ID) ||
    stored.loadouts.some((l) => l.id !== DEFAULT_SET_ID) ||
    stored.calibrations.length > 0;
  if (!something) return false;
  await applyImport(await planImport(stored), false);
  return true;
}
