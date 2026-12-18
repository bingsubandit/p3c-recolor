// Stage 3C gap G1: the uncalibrated part preview uses the set's published estimate, the mix path's model.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Sets from './sets';
import * as Cal from './calibration/store';
import type { FilamentSet, SetFilament } from './filaments';
import { engineModel } from './lightmodel/engine';
import { predictObs } from './lightmodel/v2/predict';
import { BACKGROUND_R } from './lightmodel/v2/transparent';
import type { ObsGeometry } from './lightmodel/v2/types';
import { partLightModel, previewPhotons, seeThroughColor } from './seeThrough';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

const tint: SetFilament = {
  slot: 2,
  name: 'Tint',
  hex: '#3AA8C8',
  td: 6,
  transparency: { kind: 'tinted', attenuationMm: 4 },
};
const set: FilamentSet = {
  id: 'g1-est',
  name: 'g1-est',
  filaments: [
    { slot: 1, name: 'White', hex: '#FFFFFF', td: 5 },
    tint,
    { slot: 3, name: 'Black', hex: '#101010', td: 1.5 },
  ],
};
const until = async (f: () => boolean, ms = 60_000) => {
  const t0 = Date.now();
  while (!f()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};
const T = { kind: 'tinted', thicknessMm: 2 } as const;

beforeEach(() =>
  Sets.configureEstimate({
    auto: true,
    delayMs: 0,
    options: { photons: 200, workers: 0 },
  }),
);
afterEach(async () => {
  Sets.configureEstimate({ auto: false, delayMs: 1500, options: {} });
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('part preview and the published estimate', () => {
  it('provisional prior until the estimate publishes, then the model; composeModel never runs on the main thread', async () => {
    const getter = vi.fn(() => Cal.currentModel());
    await Sets.saveSet(set);
    // estimate pending: no calibration, the preview takes no model and never reads the store fallback
    expect(Sets.getEstimateState()).toBe('provisional');
    expect(Cal.currentCalibration()).toBeNull();
    const before = partLightModel(Cal.currentCalibration() !== null, getter);
    expect(before).toBeUndefined();
    expect(getter).not.toHaveBeenCalled();
    const prior = seeThroughColor(T, 2, tint, before);
    expect(prior).toEqual(seeThroughColor(T, 2, tint));

    await until(() => Sets.getEstimateState() === 'finished');
    const m = partLightModel(Cal.currentCalibration() !== null, getter);
    expect(getter).toHaveBeenCalledTimes(1);
    expect(m).toBeDefined();
    // the model is the published estimate: the one the mix path builds its table from
    const c = seeThroughColor(T, 2, tint, m);
    expect(c.lin).not.toEqual(prior.lin);

    // a one-filament part equals the mix path's one-filament observation exactly
    const v2 = engineModel(m!);
    const g: ObsGeometry = {
      mode: 'top',
      theta: 0,
      psi: 0,
      depth: 2,
      layer: v2.layer,
      backing: { kind: 'lambert', r: BACKGROUND_R.white },
    };
    const q = predictObs(v2, { comps: [1], ratios: [1] }, g, {
      photons: previewPhotons(2),
      seed: 7,
    });
    expect(c.lin).toEqual(q.value.map((v) => Math.min(1, Math.max(0, v))));
  });

  it('a group with no slot filament keeps the tint fallback, with or without a model', async () => {
    await Sets.saveSet(set);
    await until(() => Sets.getEstimateState() === 'finished');
    const m = Cal.currentModel();
    const t = { kind: 'tinted', tintHex: '#D02020', attenuationMm: 2 } as const;
    const a = seeThroughColor(t, 2);
    expect(a.hex).toMatch(/^#[0-9A-F]{6}$/i);
    expect(seeThroughColor(t, 2, undefined, m)).toEqual(a);
    expect(seeThroughColor(t, 2, { hex: tint.hex }, m)).toEqual(
      seeThroughColor(t, 2, { hex: tint.hex }),
    );
  });
});
