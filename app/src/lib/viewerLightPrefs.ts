// The viewer lighting choice (preset and the light direction per preset) kept in localStorage.
import { KEYS } from './state/storage';
import {
  DEFAULT_LIGHT,
  LIGHT_PRESETS,
  presetDir,
  presetOf,
  type LightDir,
  type LightId,
} from './viewerLighting';

export const LIGHT_KEY = KEYS.viewerLight;

export interface LightPrefs {
  id: LightId;
  /** directions the user moved a preset's key to; absent = the preset's own */
  dirs: Partial<Record<LightId, LightDir>>;
}

export const defaultLightPrefs = (): LightPrefs => ({
  id: DEFAULT_LIGHT,
  dirs: {},
});

const finite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** Reads the stored choice; anything unreadable gives the default (Colour-true). */
export function loadLightPrefs(
  store: Pick<Storage, 'getItem'> | undefined = safeStorage(),
): LightPrefs {
  try {
    const raw = store?.getItem(LIGHT_KEY);
    if (!raw) return defaultLightPrefs();
    const o = JSON.parse(raw) as Partial<LightPrefs>;
    const id = LIGHT_PRESETS.some((p) => p.id === o.id)
      ? (o.id as LightId)
      : DEFAULT_LIGHT;
    const dirs: LightPrefs['dirs'] = {};
    for (const p of LIGHT_PRESETS) {
      const d = o.dirs?.[p.id];
      if (d && finite(d.az) && finite(d.el))
        dirs[p.id] = { az: d.az, el: Math.min(90, Math.max(0, d.el)) };
    }
    return { id, dirs };
  } catch {
    return defaultLightPrefs();
  }
}

/** True when the user has picked a preset before (a stored choice exists). */
export function hasStoredLight(
  store: Pick<Storage, 'getItem'> | undefined = safeStorage(),
): boolean {
  try {
    return !!store?.getItem(LIGHT_KEY);
  } catch {
    return false;
  }
}

export function saveLightPrefs(
  prefs: LightPrefs,
  store: Pick<Storage, 'setItem'> | undefined = safeStorage(),
) {
  try {
    store?.setItem(LIGHT_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode or full: the choice just does not persist */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** The key direction in effect for the chosen preset. */
export const dirOf = (prefs: LightPrefs): LightDir =>
  prefs.dirs[prefs.id] ?? presetDir(presetOf(prefs.id));
