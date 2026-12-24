import { useState } from 'react';
import {
  loadLightPrefs,
  saveLightPrefs,
  type LightPrefs,
} from '../lib/viewerLightPrefs';
import type { LightId } from '../lib/viewerLighting';

export interface ViewerLight {
  /** the lighting in effect, for both views: the stored choice or the default */
  light: LightPrefs;
  /** a new preset or key direction; applies to both views and is stored */
  change: (next: LightPrefs) => void;
  /** a preset picked from the list, keeping the key directions */
  pick: (id: LightId) => void;
}

/** The viewer lighting preset and key direction, kept in localStorage. */
export function useViewerLight(): ViewerLight {
  const [light, setLight] = useState<LightPrefs>(() => loadLightPrefs());
  const change = (next: LightPrefs) => {
    setLight(next);
    saveLightPrefs(next);
  };
  return { light, change, pick: (id) => change({ ...light, id }) };
}
