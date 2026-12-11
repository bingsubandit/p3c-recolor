// Simulated raw windows for the joint-likelihood tests: a truth ModelV2 predicts every surface of the plate (kernel,
// v3/synth truthSurface), and a known per-photo nuisance turns the prediction into the raw mean of the window:
//   raw = gain_c * (field(u, z, group) * (R + sheen(class)) + flare), then relative noise
// (the photometric model of fitv2/photometric.ts: one grey light field, a gain per channel, a grey flare, a grey sheen).
// No camera or renderer: the MeasuredV3 carries the layout boxes and the readings only.
import type { RGB } from '../../src/lib/color';
import { layoutBoxes } from '../../src/lib/calibration/v3/layout';
import { pinPlace, piecePins } from '../../src/lib/calibration/v3/pins';
import type { JointFrame } from '../../src/lib/calibration/v3/jointWindows';
import type {
  MeasuredV3,
  PlateV3Plan,
  RawReading,
} from '../../src/lib/calibration/v3/types';
import { sceneCamera } from '../../src/lib/calibration/v3/synth';
import { predictObs } from '../../src/lib/lightmodel/v2/predict';
import type { ModelV2 } from '../../src/lib/lightmodel/v2/types';
import { gauss, rng, sceneCentres } from './simObsV3';
import { surfaceId, truthSurface } from './synthV3Truth';

export interface JointNuisance {
  /** relative field: 1 + a u + b u^2 (+ c z) on the wall group, per photo */
  a: number;
  b: number;
  c: number;
  /** roof group scale relative to the wall / top group */
  roof: number;
  gain: RGB;
  /** grey flare, reflectance units (veiling glare, at the camera, scaled by the gain) */
  flare: number;
  /** sheen in reflectance units (added to R, so the field multiplies it) */
  sheen: Partial<Record<'wall' | 'roof' | 'top', number>>;
}

export const NUIS_A: JointNuisance = {
  a: 0.15,
  b: -0.1,
  c: 0.02,
  roof: 0.8,
  gain: [0.36, 0.34, 0.3],
  flare: 0.008,
  sheen: { wall: 0, roof: 0.015, top: 0 },
};

export interface JointSim {
  frames: JointFrame[];
  truthOf: Map<string, RGB>;
}

/** Raw windows of the listed units (all pins and the wedge groups `groups` of the strip) in one frame per view. */
export function simulateJoint(o: {
  plan: PlateV3Plan;
  truth: ModelV2;
  units: number[];
  groups?: number[];
  nuisance?: (photo: 'F' | 'T', piece: number) => JointNuisance;
  noise?: number;
  seed?: number;
  photons?: number;
}): JointSim {
  const { plan, truth } = o;
  const r = rng(o.seed ?? 1);
  const noise = o.noise ?? 0.004;
  const photons = o.photons ?? 8000;
  const nuis = o.nuisance ?? (() => NUIS_A);
  const frames: JointFrame[] = [];
  const truthOf = new Map<string, RGB>();
  const cache = new Map<string, RGB>();
  plan.pieces.forEach((pc, piece) => {
    for (const photo of ['F', 'T'] as const) {
      if (!pc.photos.includes(photo)) continue;
      const boxes = layoutBoxes(plan, photo, undefined, piece);
      if (!boxes.length) continue;
      const cameras = sceneCentres(plan, piece);
      const nu = nuis(photo, piece);
      const pins =
        pc.kind === 'row'
          ? piecePins(plan, piece).map((k) => pinPlace(plan, k))
          : [];
      const xa = pins.length ? pins[0].x0 + pins[0].w / 2 : 0;
      const xb = pins.length
        ? pins[pins.length - 1].x0 + pins[pins.length - 1].w / 2
        : 1;
      const xm = (xa + xb) / 2,
        hl = (xb - xa) / 2;
      const readings: RawReading[] = [];
      for (const b of boxes) {
        if (
          b.unit !== undefined &&
          !b.feature.startsWith('pin') &&
          b.feature !== 'base' &&
          !o.units.includes(b.unit)
        )
          continue;
        if (b.group !== undefined && o.groups && !o.groups.includes(b.group))
          continue;
        const s = truthSurface(plan, surfaceId(b.id), { cameras });
        if (!s) continue;
        const key = JSON.stringify([s.recipe, s.geometry]);
        let R = cache.get(key);
        if (!R) {
          R = predictObs(truth, s.recipe, s.geometry, { photons, seed: 7 })
            .value;
          cache.set(key, R);
        }
        truthOf.set(b.id, R);
        const cx = b.corners3d.reduce((q, p) => q + p[0], 0) / 4;
        const cz = b.corners3d.reduce((q, p) => q + p[2], 0) / 4;
        const u = hl > 0 && pc.kind === 'row' ? (cx - xm) / hl : 0;
        const roof = ['roofF', 'roofT', 'pinRoofF', 'pinRoofT'].includes(
          b.feature,
        );
        const field =
          (1 +
            nu.a * u +
            nu.b * u * u +
            (photo === 'F' && !roof ? (nu.c * (cz - 5)) / 5 : 0)) *
          (roof ? nu.roof : 1);
        const cls =
          s.geometry.mode === 'top'
            ? 'top'
            : s.geometry.theta >= 80
              ? 'wall'
              : 'roof';
        const lin = R.map(
          (v, c) =>
            nu.gain[c] *
            (field * (v + (nu.sheen[cls] ?? 0)) + nu.flare) *
            (1 + noise * gauss(r)),
        ) as RGB;
        const reading: RawReading = {
          id: b.id,
          lin,
          n: 400,
          clipFrac: 0,
          crushFrac: 0,
          spread: 0.01,
        };
        if (b.feature.startsWith('pin'))
          reading.central = { lin, n: 200, clipFrac: 0 };
        readings.push(reading);
      }
      const m: MeasuredV3 = {
        piece,
        camera: sceneCamera(plan, photo, { piece }).cam,
        readings,
        features: boxes,
        issues: [],
        raw: true,
      };
      frames.push({ photo, frame: 0, m });
    }
  });
  return { frames, truthOf };
}
