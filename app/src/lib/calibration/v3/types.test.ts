// Compile-time contract check (WS0): one value of each union member. `tsc -b` is the real test.
import { describe, expect, it } from 'vitest';
import type {
  Backing,
  ModelV2,
  ObsGeometry,
  Prediction,
} from '../../lightmodel/v2/types';
import type { FitV2Options, FitV2Result } from '../fitv2/types';
import type { FeatureKind, ObservationV2 } from './types';

const recipe = { comps: [0], ratios: [1] };

const backings: Backing[] = [
  { kind: 'mirror' },
  { kind: 'mirror', r: 0.93 },
  { kind: 'escape' },
  { kind: 'lambert', r: 0.9 },
  { kind: 'solid', material: 3, thickness: 7.58, then: { kind: 'escape' } },
  {
    kind: 'cavity',
    gap: 5.48,
    farWall: { recipe, depth: 1.26 },
    then: { kind: 'escape' },
  },
  {
    kind: 'infill',
    density: 0.15,
    recipe,
    thickness: 8,
    then: { kind: 'escape' },
  },
];

const geometries: ObsGeometry[] = [
  {
    mode: 'face',
    theta: 90,
    psi: 15,
    depth: 1.26,
    layer: 0.2,
    backing: backings[5],
  },
  {
    mode: 'face',
    theta: 90,
    psi: 15,
    depth: 0.42,
    layer: 0.2,
    backing: { zSplit: 3.5, below: backings[4], above: backings[4] },
    window: { z0: 1.4, z1: 2.6 },
  },
  {
    mode: 'top',
    theta: 0,
    psi: 0,
    depth: 1,
    layer: 0.2,
    backing: backings[3],
    window: {
      x0: 1.7,
      x1: 4,
      xEdge: 0,
      left: backings[3],
      right: backings[3],
    },
  },
  {
    mode: 'transmit',
    theta: 0,
    psi: 0,
    depth: 1,
    layer: 0.2,
    backing: backings[2],
  },
];

const features: FeatureKind[] = [
  'wall',
  'skinK',
  'skinW',
  'roofF',
  'roofT',
  'top',
  'pinMid',
  'pinLow',
  'pinRoofF',
  'pinRoofT',
  'pinTop',
  'wedgeK',
  'wedgeW',
];

const modelMirror: ModelV2 = {
  family: 'v2',
  filaments: [{ mut: [1, 1, 1], alb: [0.5, 0.5, 0.5] }],
  ri: 0.6,
  interior: { kind: 'mirror', rback: 0.93 },
  layer: 0.2,
  depth: 1.26,
  blackModel: 'patch',
};
const modelCavity: ModelV2 = {
  ...modelMirror,
  interior: { kind: 'cavity' },
  blackModel: 'physical',
  black: { dK: 0.002, dC: 0.004, hW: 0.1, hC: 0.3 },
};

const obs: ObservationV2 = {
  id: 'u0:wall',
  unit: 0,
  feature: 'wall',
  photo: 'F',
  recipe,
  geometry: geometries[0],
  raw: [0.1, 0.2, 0.3],
  ref: null,
  orient: 'wall',
  sigma: 1.2,
  warnings: [],
};

const prediction: Prediction = { value: [0.1, 0.2, 0.3] };

const options: FitV2Options = { blackModel: 'select' };
const optionsFull: FitV2Options = {
  free: [5],
  blackModel: 'physical',
  fitG: true,
  interior: 'cavity',
  raw: { F: true, T: false },
};

const result: FitV2Result = {
  model: modelCavity,
  nuisance: {},
  posteriorSd: {},
  residuals: [],
  warnings: [],
  work: { photonSteps: 0, passes: 0 },
};

describe('v3 / v2 contracts', () => {
  it('instantiates every union member', () => {
    expect(backings.map((b) => b.kind)).toHaveLength(7);
    expect(geometries.map((g) => g.mode)).toEqual([
      'face',
      'face',
      'top',
      'transmit',
    ]);
    expect(features).toHaveLength(13);
    expect([
      modelMirror,
      modelCavity,
      obs,
      prediction,
      options,
      optionsFull,
      result,
    ]).toHaveLength(7);
  });
});
