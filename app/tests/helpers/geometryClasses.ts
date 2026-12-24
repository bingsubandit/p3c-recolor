import { anchorWhite, drawTruth, priorModel, simulateObs } from './simObsV3';
import type { ModelV2, ObsGeometry } from '../../src/lib/lightmodel/v2/types';

/** One observation per geometry class (mode, angle, backing chain, mix or solo, feature) of the plate, and the truth. */
export const backingClass = (g: ObsGeometry): string => {
  const kinds: string[] = [];
  const walk = (b: unknown): void => {
    if (!b || typeof b !== 'object') return;
    const o = b as Record<string, unknown>;
    if ('zSplit' in o) {
      kinds.push('zsplit');
      walk(o.below);
      walk(o.above);
      return;
    }
    kinds.push(String(o.kind));
    walk(o.then);
  };
  walk(g.backing);
  if (g.window && 'xEdge' in g.window) kinds.push('xedge');
  return [...new Set(kinds)].join('+');
};

export function setupClasses() {
  const prior = priorModel();
  const truth: ModelV2 = {
    ...anchorWhite(drawTruth(prior, 8), 4, 6000),
    deposit: 0.02,
  };
  const sim = simulateObs({
    truth,
    units: [10, 12, 3, 2, 1, 0],
    groups: [0, 3],
    photons: 1000,
    noise: 0.003,
  });
  const seen = new Set<string>();
  const picks = sim.obs.filter((o) => {
    const key = `${o.geometry.mode}${o.geometry.theta}|${backingClass(o.geometry)}|${o.recipe.comps.length > 1 ? 'mix' : 'solo'}|${o.feature}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { truth, picks };
}
