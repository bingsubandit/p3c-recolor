// Scenes and scoring for the joint photometric fit (project/research/methods-audit-2026-12.md, "Joint versus
// sequential"). A scene has KNOWN optics: a truth ModelV2 predicts the reflectance of every plate surface (units, pins,
// wedge tiles, bases) with the kernel, v3/synth.ts paints them under a random light field, glare, PSF, veil, bleed,
// jitter and noise (SceneSpec.albedo), and two pipelines read the same photos:
//   sequential: measureRobust (field, black level, glare, Birge, sigma budget) -> buildObservationsV3 -> ratio-form fit;
//   joint:      raw window means of every frame -> fit with the nuisances eliminated by variable projection.
// Scores: recovery of the optics parameters against the truth, the Laplace intervals (|error| / sd), and the predictive
// dE00 of held-out recipes against the truth model's own predictions. Synthetic data only.
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { measureRobust } from '../src/lib/calibration/v3/robust';
import { measureV3 } from '../src/lib/calibration/v3/measure';
import { buildObservationsV3 } from '../src/lib/calibration/v3/observations';
import {
  buildJointWindows,
  type JointFrame,
} from '../src/lib/calibration/v3/jointWindows';
import { BASE_CELLS } from '../src/lib/calibration/v3/layout';
import { pinPlace } from '../src/lib/calibration/v3/pins';
import {
  regions,
  renderRealistic,
  sampleScene,
  type LightFamily,
  type SceneSpec,
} from '../src/lib/calibration/v3/synth';
import type { PlateV3Plan, V3Photo } from '../src/lib/calibration/v3/types';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import type { FitV2Result } from '../src/lib/calibration/fitv2/types';
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { enumerateRecipes } from '../src/lib/lightmodel/model';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import {
  anchorWhite,
  cmykwPlan,
  drawTruth,
  priorModel,
  sceneCentres,
} from '../tests/helpers/simObsV3';
import { surfaceId, truthSurface } from '../tests/helpers/synthV3Truth';

export interface JointScene {
  plan: PlateV3Plan;
  seed: number;
  spec: SceneSpec;
  truth: ModelV2;
  photos: V3Photo[];
  frames: JointFrame[];
}

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h % 0x3fffffff;
};
const lum = (v: number[]) => (v[0] + v[1] + v[2]) / 3;

/** Piece a region id lies on. */
function pieceOfRegion(plan: PlateV3Plan, id: string): number {
  const [, kind, a, b] = id.split(':');
  void b;
  const n = Number(a);
  if (kind === 'wedgeK' || kind === 'wedgeW')
    return plan.pieces.findIndex((p) => p.kind === 'wedge');
  if (kind === 'base') return Math.floor(n / BASE_CELLS);
  if (kind.startsWith('pin')) return pinPlace(plan, n).piece;
  return plan.units[n].piece;
}

/** The albedo of every region of the plate from a truth model (kernel at `photons` per channel). */
export function truthAlbedo(
  plan: PlateV3Plan,
  truth: ModelV2,
  photons: number,
): {
  albedo: Map<string, [number, number, number]>;
  q: Map<string, [number, number, number]>;
} {
  const albedo = new Map<string, [number, number, number]>();
  const ids = new Set<string>();
  for (const photo of ['F', 'T'] as const)
    for (const r of regions(plan, photo, 1)) ids.add(r.id);
  for (const id of ids) {
    const piece = pieceOfRegion(plan, id);
    const s = truthSurface(plan, surfaceId(id), {
      cameras: sceneCentres(plan, piece),
    });
    if (!s) continue;
    albedo.set(
      id,
      predictObs(truth, s.recipe, s.geometry, {
        photons,
        seed: hash(id),
      }).value as [number, number, number],
    );
  }
  // colour fraction of every unit window against the white pin of its kind (the bleed of the renderer uses it)
  const q = new Map<string, [number, number, number]>();
  const wPin = (kind: string) => {
    const k = plan.pieces
      .filter((p) => p.kind === 'row')
      .flatMap((p) =>
        Array.from({ length: p.pinCount }, (_, j) => p.pinFirst + j),
      )
      .find((k) => pinPlace(plan, k).colour === 'W')!;
    return albedo.get(
      kind === 'wall' || kind === 'skinK' || kind === 'skinW'
        ? `F:pin:${k}`
        : kind === 'roofF'
          ? `F:pinRoofF:${k}`
          : kind === 'roofT'
            ? `T:pinRoofT:${k}`
            : `T:pinTop:${k}`,
    )!;
  };
  for (const [id, a] of albedo) {
    const kind = id.split(':')[1];
    if (kind.startsWith('pin') || kind.startsWith('wedge') || kind === 'base')
      continue;
    const w = wPin(kind);
    q.set(
      id,
      a.map((v, c) => Math.min(1, Math.max(0.01, v / w[c]))) as [
        number,
        number,
        number,
      ],
    );
  }
  return { albedo, q };
}

export interface SceneOptions {
  frames?: number;
  size?: { width: number; height: number };
  truthPhotons?: number;
  /** Diagnosis only: switch off scene effects (psf, veil, bleed) of the renderer. */
  off?: {
    psf?: boolean;
    veil?: boolean;
    bleed?: boolean;
    hot?: boolean;
    jitter?: boolean;
    glare?: boolean;
    baseline?: boolean;
  };
}

/** A scene with known optics, rendered in `frames` frames of every view of every piece. */
export function makeScene(
  seed: number,
  family: LightFamily,
  o: SceneOptions = {},
): JointScene {
  const plan = cmykwPlan();
  const truth = anchorWhite(drawTruth(priorModel(), seed));
  const spec = sampleScene(plan, seed, family);
  if (o.off?.psf) spec.psf = 0;
  if (o.off?.veil) spec.veil = 0;
  if (o.off?.bleed) spec.bleed = 0;
  if (o.off?.jitter) spec.family = { ...spec.family, jitter: 0 };
  if (o.off?.glare) spec.glare = { ...spec.glare, amp: 0 };
  if (o.off?.baseline) spec.baseline = 0;
  if (o.off?.hot) spec.hot = { ...spec.hot, amp: 0 };
  const { albedo, q } = truthAlbedo(plan, truth, o.truthPhotons ?? 20000);
  spec.albedo = albedo;
  for (const [id, v] of q) spec.q.set(id, v);
  const photos: V3Photo[] = [];
  const frames: JointFrame[] = [];
  const nF = o.frames ?? 3;
  plan.pieces.forEach((pc, piece) => {
    for (const photo of ['F', 'T'] as const) {
      if (!pc.photos.includes(photo)) continue;
      for (let f = 0; f < nF; f++) {
        const fr = renderRealistic(plan, spec, photo, piece, f, o.size);
        const ph: V3Photo = {
          id: photo,
          piece,
          image: fr.image,
          clicks: fr.clicks,
          checks: fr.checks,
        };
        photos.push(ph);
        frames.push({ photo, frame: f, m: measureV3(plan, ph, {}) });
      }
    }
  });
  return { plan, seed, spec, truth, photos, frames };
}

export type Pipeline = 'sequential' | 'joint';

export interface FitOpts {
  photons: number;
  workers: number;
  maxIter?: number;
  /** Joint fit: extra JointOptions (fieldSpline, discrepancy, rounds ...). */
  joint?: Record<string, unknown>;
}

/** Fit a scene with one pipeline from the shipped prior. */
export async function fitScene(
  sc: JointScene,
  pipeline: Pipeline,
  o: FitOpts,
): Promise<FitV2Result & { wallS: number; nObs: number }> {
  const prior = priorModel();
  const t0 = performance.now();
  const base = {
    blackModel: 'patch' as const,
    free: [0, 1, 2, 3, 4],
    photons: o.photons,
    workers: o.workers,
    ...(o.maxIter ? { maxIter: o.maxIter } : {}),
  };
  if (pipeline === 'sequential') {
    const rob = measureRobust(sc.plan, sc.photos);
    const built = buildObservationsV3(sc.plan, { F: rob.F, T: rob.T });
    const res = await runFitV2(prior, built.obs, {
      ...base,
      raw: { F: true, T: true },
    });
    return {
      ...res,
      wallS: (performance.now() - t0) / 1000,
      nObs: built.obs.length,
    };
  }
  const jw = buildJointWindows(sc.plan, sc.frames);
  const res = await runFitV2(prior, [], {
    ...base,
    joint: {
      windows: jw.windows,
      ...(o.joint ?? {}),
    },
  });
  return {
    ...res,
    wallS: (performance.now() - t0) / 1000,
    nObs: jw.windows.length,
  };
}

export interface ParamError {
  key: string;
  /** Error in the natural scale of the parameter's class: ln ratio for mut, absolute for alb, ri, paper. */
  err: number;
  /** err / posterior sd in the same scale. */
  z: number;
  cls: 'mut' | 'alb' | 'ri' | 'other';
}

/** Recovery of the optics parameters against the truth model. */
export function paramErrors(
  res: FitV2Result,
  truth: ModelV2,
  sdOverride?: Record<string, number>,
): ParamError[] {
  const out: ParamError[] = [];
  const sd = sdOverride ?? res.posteriorSd;
  for (const [key, est] of Object.entries(res.params ?? {})) {
    const [k, f, c] = key.split(':');
    let tv: number | undefined,
      cls: ParamError['cls'] = 'other';
    if (k === 'mut') {
      tv = truth.filaments[Number(f)].mut[Number(c)];
      cls = 'mut';
    } else if (k === 'alb') {
      tv = truth.filaments[Number(f)].alb[Number(c)];
      cls = 'alb';
    } else if (k === 'ri') {
      tv = truth.ri;
      cls = 'ri';
    } else continue;
    const s = sd[key];
    // mut is a log parameter: error and sd in ln units
    const err = cls === 'mut' ? Math.log(est / tv) : est - tv;
    const sdc = cls === 'mut' ? s / est : s;
    out.push({ key, err, z: err / Math.max(1e-12, sdc), cls });
  }
  return out;
}

/** Predictive dE00 of recipes off the plate at a wall, a roof and a top: the fitted model against the truth model. */
export function heldOut(
  fit: ModelV2,
  truth: ModelV2,
  nRecipes: number,
  photons: number,
): number[] {
  const grid = enumerateRecipes(5, 20);
  const step = Math.max(1, Math.floor(grid.length / nRecipes));
  const picks = grid.filter((_, i) => i % step === 0).slice(0, nRecipes);
  const out: number[] = [];
  let seed = 900000;
  for (const recipe of picks)
    for (const a of [90, 30, 'top'] as (number | 'top')[]) {
      const geometry = bakeGeometry(truth, recipe, a);
      const p = predictObs(fit, recipe, geometry, { photons, seed: seed++ })
        .value as RGB;
      const t = predictObs(truth, recipe, geometry, { photons, seed: seed - 1 })
        .value as RGB;
      out.push(deltaE00(linToLab(p), linToLab(t)));
    }
  return out;
}

export const quantile = (v: number[], p: number): number => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
