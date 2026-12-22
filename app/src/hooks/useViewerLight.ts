import { useState } from 'react';
import {
  hasStoredLight,
  loadLightPrefs,
  saveLightPrefs,
  type LightPrefs,
} from '../lib/viewerLightPrefs';
import { defaultLightFor, type LightId } from '../lib/viewerLighting';

export interface ViewerLight {
  /** the lighting in effect: the stored choice, or the view's own default until one is picked */
  light: LightPrefs;
  /** a new preset or key direction; applies to both views and is stored */
  change: (next: LightPrefs) => void;
  /** a preset picked from the list, keeping the key directions */
  pick: (id: LightId) => void;
}

/** The viewer lighting preset and key direction, kept in localStorage. */
export function useViewerLight(mode: 'painted' | 'predicted'): ViewerLight {
  const [prefs, setPrefs] = useState<LightPrefs>(() => loadLightPrefs());
  // until the user picks a preset, each view starts on its own default (defaultLightFor); a pick applies to both
  const [chosen, setChosen] = useState(() => hasStoredLight());
  const light: LightPrefs = chosen
    ? prefs
    : { ...prefs, id: defaultLightFor(mode) };
  const change = (next: LightPrefs) => {
    setPrefs(next);
    setChosen(true);
    saveLightPrefs(next);
  };
  return { light, change, pick: (id) => change({ ...light, id }) };
}
