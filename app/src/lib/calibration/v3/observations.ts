// The v3 observation builder (WS5): the one place where the plate's physical meaning is encoded. It turns the
// plan, the raw readings and the camera of each photo into ObservationV2[]: the geometry of every feature, the
// geometry and raw reading of its local K and W references, sigma, and warnings. No model and no kernel are
// involved; WS7 predicts the sample and its references from the same geometry.
//
// ψ (ObsGeometry.psi) comes from the measured camera, per feature, not a constant. Convention, from the kernel
// (lightmodel/v2/kernel.ts): in face mode the camera direction is cos ψ·n − sin ψ·t, n the outward face normal and
// t the face tangent pointing up the slope, so positive ψ = camera below the face normal. With e the camera's
// elevation in the unit's cross-section plane (y, z), measured from the front horizontal (e > 90 when the camera
// is behind the feature): a face at θ has ψ = (90 − θ) − e. A vertical wall is symmetric under z → −z (its layers
// are periodic and the kernel's face is unbounded in z), so its ψ is folded to |e|. In top mode the camera
// direction is (−sin ψ, cos ψ) in (x, up) with x the lateral axis whose negative side is the front (the K half of
// the wedge strip), so a top has ψ = 90 − e: positive when the camera leans to the front. Out-of-plane camera
// directions (yaw) are outside the 2D kernel and ignored.
//
// Sample windows: a face's sample box spans whole layer periods, so a z window is the same as the kernel's default
// entry over one period; z windows are therefore only set for z-dependent (ZCore) backings (none on this plate),
// which keeps the geometry canonical. Lateral windows (wedge tiles) carry physics and are kept.
import type { RGB } from '../../color';
import type {
  Backing,
  ObsGeometry,
  RecipeRef,
} from '../../lightmodel/v2/types';
import type { Observation } from '../../lightmodel/calibrate';
import type { Model } from '../../lightmodel/model';
import {
  MAX_NUB_BLACK,
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
} from '../measure';
import { BASE_Z, featureId, layoutBoxes } from './layout';
import { cameraCentre } from './camera';
import { verticalRatio } from './measure';
import type {
  FeatureKind,
  MeasuredV3,
  ObsReference,
  ObservationV2,
  Orient,
  PhotoId,
  PlateV3Plan,
  RawReading,
  V3,
} from './types';
import { WEDGE_FAR, WEDGE_NEAR, wedgeId } from './wedge';

/** Layer height of the plate, mm (the generator's object setting). */
export const PLATE_LAYER = 0.2;
/** Top shell: 5 layers. */
export const TOP_SHELL_LAYERS = 5;
/** Lab sigma per feature class. */
export const SIGMA = { face: 1.2, roof: 1.5, top: 1.5 } as const;
/** Paper under the plate (T photo), the prior mean of the fitted nuisance. */
export const PAPER_R = 0.9;
/** A reference or sample with more clipped pixels than this is flagged. */
export const CLIP_WARN = 0.05;
/** More than this and the reading is dropped. */
export const CLIP_DROP = 0.5;
/** Crushed pixels beyond this fraction (not for the K reference, which is dark by design) is flagged. */
export const CRUSH_WARN = 0.5;

export interface BuildOptions {
  /** Wall psi (camera elevation in F), degrees; default from the F camera. */
  psiF?: number;
  /** Camera tilt from vertical in T, degrees; default from the T camera. */
  psiT?: number;
  /** Interior backing of walls and roofs: 'cavity' (default) or the legacy 'mirror'. */
  interior?: 'cavity' | 'mirror';
  /** Reflectance of the paper under the plate. */
  paperR?: number;
}

export interface BuildResult {
  obs: ObservationV2[];
  dropped: { id: string; reason: string }[];
}

type Photos = { F?: MeasuredV3; T?: MeasuredV3 };

const solo = (slot: number): RecipeRef => ({ comps: [slot - 1], ratios: [1] });
const unitRecipe = (plan: PlateV3Plan, i: number): RecipeRef => ({
  comps: plan.units[i].recipe.slots.map((s) => s - 1),
  ratios: [...plan.units[i].recipe.ratios],
});
const round2 = (v: number): number => Math.round(v * 100) / 100 + 0;
const mean = (v: RGB): number => (v[0] + v[1] + v[2]) / 3;
const scale = (v: RGB, r: RGB): RGB => [v[0] * r[0], v[1] * r[1], v[2] * r[2]];

/** Reading usable as a reference: present, not clipped, and (K only) really dark unless the K is translucent. */
function refProblem(
  r: RawReading | undefined,
  kind: 'K' | 'W',
  translucentK: boolean,
): string | undefined {
  if (!r || !r.n) return 'no reading';
  if (r.clipFrac > CLIP_WARN) return 'clipped';
  if (kind === 'K' && !translucentK && mean(r.lin) > MAX_NUB_BLACK)
    return 'reads too bright (glare?)';
  if (kind === 'W' && r.crushFrac > CRUSH_WARN) return 'crushed';
  return undefined;
}

/** Candidate indices ordered by distance from `i` (i first). */
function nearest(i: number, n: number): number[] {
  const out = [i];
  for (let d = 1; d < n; d++) {
    if (i - d >= 0) out.push(i - d);
    if (i + d < n) out.push(i + d);
  }
  return out;
}

/** The backing behind a wall or roof recipe region of depth `depth`. */
function wallBacking(
  plan: PlateV3Plan,
  recipe: RecipeRef,
  depth: number,
  interior: 'cavity' | 'mirror',
): Backing {
  if (interior === 'mirror') return { kind: 'mirror' };
  return {
    kind: 'cavity',
    gap: plan.geometry.ud - 2 * depth,
    farWall: { recipe, depth },
    then: { kind: 'escape' },
  };
}

class Builder {
  obs: ObservationV2[] = [];
  dropped: { id: string; reason: string }[] = [];
  readonly wallDepth: number;
  readonly interior: 'cavity' | 'mirror';
  readonly paperR: number;
  readonly kRecipe: RecipeRef;
  readonly wRecipe: RecipeRef;
  private byId: Record<string, Map<string, RawReading>> = {};
  /** Camera centre per photo (plate mm). */
  private centre: Partial<Record<PhotoId, V3>> = {};

  readonly plan: PlateV3Plan;
  readonly photos: Photos;
  readonly opts: BuildOptions;

  constructor(plan: PlateV3Plan, photos: Photos, opts: BuildOptions) {
    this.plan = plan;
    this.photos = photos;
    this.opts = opts;
    this.wallDepth = plan.geometry.wallLoops * plan.geometry.lineWidth;
    this.interior = opts.interior ?? 'cavity';
    this.paperR = opts.paperR ?? PAPER_R;
    this.kRecipe = solo(plan.refK);
    this.wRecipe = solo(plan.refW);
    for (const p of ['F', 'T'] as const) {
      const m = photos[p];
      if (m) {
        this.byId[p] = new Map(m.readings.map((r) => [r.id, r]));
        this.centre[p] = cameraCentre(m.camera);
      }
    }
  }

  read(photo: PhotoId, id: string): RawReading | undefined {
    return this.byId[photo]?.get(id);
  }

  private boxes: Partial<Record<PhotoId, ReturnType<typeof layoutBoxes>>> = {};

  /**
   * Camera elevation e (degrees) in the cross-section plane of a feature box, from the front horizontal; the
   * explicit psiF (elevation) and psiT (tilt from vertical toward the front) options override it per photo.
   */
  elevation(photo: PhotoId, id: string): number {
    if (photo === 'F' && this.opts.psiF !== undefined) return this.opts.psiF;
    if (photo === 'T' && this.opts.psiT !== undefined)
      return 90 - this.opts.psiT;
    const boxes = (this.boxes[photo] ??= layoutBoxes(this.plan, photo));
    const box = boxes.find((x) => x.id === id);
    const c = this.centre[photo];
    if (!box || !c) return photo === 'F' ? 15 : 90;
    const mid = (k: number) =>
      box.corners3d.reduce((s, q) => s + q[k], 0) / box.corners3d.length;
    return (Math.atan2(c[2] - mid(2), mid(1) - c[1]) * 180) / Math.PI;
  }

  /** ψ of a face at theta seen from the camera of `photo` (see the header). */
  facePsi(photo: PhotoId, id: string, theta: number): number {
    const psi = 90 - theta - this.elevation(photo, id);
    return round2(theta >= 90 ? Math.abs(psi) : psi);
  }

  /** ψ of a top (camera tilt toward the front). */
  topPsi(id: string): number {
    return round2(90 - this.elevation('T', id));
  }

  // ---- geometries ----------------------------------------------------------------------------------------

  /** Bare solid core seen from the front (the references and cores): a thick slab, nothing behind. */
  coreGeom(photo: PhotoId, id: string): ObsGeometry {
    return {
      mode: 'face',
      theta: 90,
      psi: this.facePsi(photo, id, 90),
      depth: this.plan.geometry.ud,
      layer: PLATE_LAYER,
      backing: { kind: 'escape' },
    };
  }

  /** A recipe wall (towers: 3 loops over the cavity, or the legacy mirror). */
  wallGeom(id: string, recipe: RecipeRef): ObsGeometry {
    return {
      mode: 'face',
      theta: 90,
      psi: this.facePsi('F', id, 90),
      depth: this.wallDepth,
      layer: PLATE_LAYER,
      backing: wallBacking(this.plan, recipe, this.wallDepth, this.interior),
    };
  }

  /** A skin of the plan's thickness over a solid core of the K or W reference filament. */
  skinGeom(id: string, core: 'K' | 'W'): ObsGeometry {
    const g = this.plan.geometry;
    return {
      mode: 'face',
      theta: 90,
      psi: this.facePsi('F', id, 90),
      depth: this.plan.skin,
      layer: PLATE_LAYER,
      backing: {
        kind: 'solid',
        material: (core === 'K' ? this.plan.refK : this.plan.refW) - 1,
        thickness: g.ud - this.plan.skin,
        then: { kind: 'escape' },
      },
    };
  }

  /** A 45 degree roof (front photo or overhead). */
  roofGeom(photo: 'F' | 'T', id: string, recipe: RecipeRef): ObsGeometry {
    return {
      mode: 'face',
      theta: 45,
      psi: this.facePsi(photo, id, 45),
      depth: this.wallDepth,
      layer: PLATE_LAYER,
      backing: wallBacking(this.plan, recipe, this.wallDepth, this.interior),
    };
  }

  /** The row base: 1 mm of the K reference filament over the paper. */
  baseBacking(): Backing {
    return {
      kind: 'solid',
      material: this.plan.refK - 1,
      thickness: BASE_Z,
      then: { kind: 'lambert', r: this.paperR },
    };
  }

  /** Top shell of 1.0 mm over the tower's cavity, its floor, the K base and the paper. */
  topGeom(id: string, recipe: RecipeRef): ObsGeometry {
    const g = this.plan.geometry;
    const depth = TOP_SHELL_LAYERS * PLATE_LAYER;
    return {
      mode: 'top',
      theta: 0,
      psi: this.topPsi(id),
      depth,
      layer: PLATE_LAYER,
      backing: {
        kind: 'cavity',
        gap: g.zTop - BASE_Z - 2 * depth,
        farWall: { recipe, depth },
        then: this.baseBacking(),
      },
    };
  }

  /** The W reference of T: a pin top, solid white all the way down to the base. */
  pinTopGeom(id: string): ObsGeometry {
    return {
      mode: 'top',
      theta: 0,
      psi: this.topPsi(id),
      depth: this.plan.geometry.zTop - BASE_Z,
      layer: PLATE_LAYER,
      backing: { kind: 'escape' },
    };
  }

  /** The K reference of T: the row base seen from above. */
  baseKGeom(id: string): ObsGeometry {
    return {
      mode: 'top',
      theta: 0,
      psi: this.topPsi(id),
      depth: BASE_Z,
      layer: PLATE_LAYER,
      backing: { kind: 'lambert', r: this.paperR },
    };
  }

  /** The base halves of the wedge strip: 1.2 mm of the K or W reference filament over the paper. */
  halfBacking(half: 'K' | 'W'): Backing {
    return {
      kind: 'solid',
      material: (half === 'K' ? this.plan.refK : this.plan.refW) - 1,
      thickness: this.plan.geometry.sbase,
      then: { kind: 'lambert', r: this.paperR },
    };
  }

  /**
   * A wedge tile of thickness t over the K|W half base, sampled on one half. The window is relative to the
   * K|W edge (xEdge 0; the K half lies at negative x). A bare tile (t = 0) has no recipe region.
   */
  wedgeGeom(id: string, half: 'K' | 'W', t: number): ObsGeometry {
    const [x0, x1] =
      half === 'K' ? [-WEDGE_FAR, -WEDGE_NEAR] : [WEDGE_NEAR, WEDGE_FAR];
    return {
      mode: 'top',
      theta: 0,
      psi: this.topPsi(id),
      depth: t,
      layer: PLATE_LAYER,
      backing: this.halfBacking(half),
      window: {
        x0,
        x1,
        xEdge: 0,
        left: this.halfBacking('K'),
        right: this.halfBacking('W'),
      },
    };
  }

  // ---- bookkeeping ---------------------------------------------------------------------------------------

  drop(id: string, reason: string): void {
    this.dropped.push({ id, reason });
  }

  push(
    o: Omit<ObservationV2, 'sigma' | 'warnings'> & {
      sigmaBase: number;
      warnings: string[];
    },
    reading: RawReading,
  ): void {
    const warnings = [...o.warnings];
    let sigma = o.sigmaBase;
    if (reading.clipFrac > CLIP_WARN) {
      warnings.push(
        `${(reading.clipFrac * 100).toFixed(0)}% of the pixels are clipped`,
      );
      sigma *= 2;
    }
    if (reading.crushFrac > CRUSH_WARN && !o.id.includes('skinK')) {
      warnings.push(
        `${(reading.crushFrac * 100).toFixed(0)}% of the pixels are crushed`,
      );
      sigma *= 2;
    }
    const { sigmaBase: _s, ...rest } = o;
    void _s;
    this.obs.push({
      ...rest,
      sigma,
      warnings,
      ...(this.plan.refTranslucent && o.ref ? { refModelDependent: true } : {}),
    });
  }

  /** The sample reading of an observation, or drop it. */
  sample(photo: PhotoId, id: string): RawReading | undefined {
    const r = this.read(photo, id);
    if (!r || !r.n) {
      this.drop(id, 'no reading');
      return undefined;
    }
    if (r.clipFrac > CLIP_DROP) {
      this.drop(id, 'more than half the pixels are clipped');
      return undefined;
    }
    return r;
  }

  /**
   * A usable reference reading from the first candidate unit or pin (own first) whose reading passes, with a
   * warning when it is not the own one.
   */
  pickRef(
    photo: PhotoId,
    kind: 'K' | 'W',
    ids: string[][],
    warnings: string[],
    what: string,
  ): RawReading | undefined {
    for (let n = 0; n < ids.length; n++) {
      const rs = ids[n].map((id) => this.read(photo, id));
      const ok = rs.filter(
        (r): r is RawReading => !refProblem(r, kind, this.plan.refTranslucent),
      );
      if (!ok.length) continue;
      if (n > 0)
        warnings.push(`${what} reference taken from a neighbouring position`);
      const lin = [0, 1, 2].map(
        (c) => ok.reduce((s, r) => s + r.lin[c], 0) / ok.length,
      ) as RGB;
      return { ...ok[0], lin };
    }
    warnings.push(`no usable ${what} reference`);
    return undefined;
  }
}

const refOf = (
  raw: RGB,
  geometry: ObsGeometry,
  recipe: RecipeRef,
): ObsReference => ({ raw, geometry, recipe });

/** Turn the readings of the measured photos into observations. */
export function buildObservationsV3(
  plan: PlateV3Plan,
  photos: Photos,
  opts: BuildOptions = {},
): BuildResult {
  const b = new Builder(plan, photos, opts);
  const n = plan.units.length;
  if (photos.F) buildF(b, n);
  if (photos.T) buildT(b, n);
  return { obs: b.obs, dropped: b.dropped };
}

/** Unit index of the solo reference unit, if the plan has one. */
function soloUnit(plan: PlateV3Plan, slot: number): number {
  return plan.units.findIndex(
    (u) => u.recipe.slots.length === 1 && u.recipe.slots[0] === slot,
  );
}

function buildF(b: Builder, n: number): void {
  const { plan } = b;
  const F = b.photos.F!;
  const order = (i: number) => nearest(i, n);
  // each unit's bare-core references
  const cores = (i: number, warnings: string[]) => {
    const k = b.pickRef(
      'F',
      'K',
      order(i).map((j) => [featureId('F', 'refK', j)]),
      warnings,
      'K',
    );
    const w = b.pickRef(
      'F',
      'W',
      order(i).map((j) => [featureId('F', 'refW', j)]),
      warnings,
      'W',
    );
    return { k, w };
  };
  const coreRefs = (
    i: number,
    k: RawReading | undefined,
    w: RawReading | undefined,
    kRaw: RGB | undefined,
    wRaw: RGB | undefined,
  ): ObservationV2['ref'] =>
    k && w && kRaw && wRaw
      ? {
          k: refOf(kRaw, b.coreGeom('F', featureId('F', 'refK', i)), b.kRecipe),
          w: refOf(wRaw, b.coreGeom('F', featureId('F', 'refW', i)), b.wRecipe),
        }
      : null;

  const lightRatio = (i: number, j: number): RGB | undefined => {
    // horizontal light variation between two units, from the white pins at the wall's height
    const pin = (u: number) => {
      const rs = [u, u + 1]
        .map((k) => b.read('F', featureId('F', 'pinMid', k)))
        .filter(
          (r): r is RawReading => !!r && r.n > 0 && r.clipFrac <= CLIP_WARN,
        );
      if (!rs.length) return undefined;
      return [0, 1, 2].map(
        (c) => rs.reduce((s, r) => s + r.lin[c], 0) / rs.length,
      ) as RGB;
    };
    const a = pin(i),
      d = pin(j);
    if (!a || !d || d.some((v) => v <= 0)) return undefined;
    return [a[0] / d[0], a[1] / d[1], a[2] / d[2]];
  };
  const kUnit = soloUnit(plan, plan.refK);
  const wUnit = soloUnit(plan, plan.refW);

  for (let i = 0; i < n; i++) {
    const recipe = unitRecipe(plan, i);
    // ---- wall: vertical ratio from the pins brings the z 5-7 references to the wall's height
    for (const feature of ['wall', 'skinK', 'skinW'] as const) {
      const id = featureId('F', feature, i);
      const s = b.sample('F', id);
      if (!s) continue;
      const warnings: string[] = [];
      const { k, w } = cores(i, warnings);
      let kRaw = k?.lin,
        wRaw = w?.lin;
      if (feature === 'wall') {
        const v = verticalRatio(F.readings, i);
        if (v) {
          if (kRaw) kRaw = scale(kRaw, v);
          if (wRaw) wRaw = scale(wRaw, v);
        } else warnings.push('no vertical light ratio from the pins');
      }
      b.push(
        {
          id,
          unit: i,
          feature,
          photo: 'F',
          recipe,
          geometry:
            feature === 'wall'
              ? b.wallGeom(id, recipe)
              : b.skinGeom(id, feature === 'skinK' ? 'K' : 'W'),
          raw: s.lin,
          ref: coreRefs(i, k, w, kRaw, wRaw),
          orient: 'wall',
          sigmaBase: SIGMA.face,
          warnings,
        },
        s,
      );
    }
    {
      // ---- front roof: the roofs of the solo K and W units, scaled to this unit by the pin ratio
      const id = featureId('F', 'roofF', i);
      const s = b.sample('F', id);
      if (s) {
        const warnings: string[] = [];
        const rk =
          kUnit >= 0 ? b.read('F', featureId('F', 'roofF', kUnit)) : undefined;
        const rw =
          wUnit >= 0 ? b.read('F', featureId('F', 'roofF', wUnit)) : undefined;
        let ref: ObservationV2['ref'] = null;
        if (
          rk &&
          rw &&
          !refProblem(rk, 'W', true) &&
          !refProblem(rw, 'W', true)
        ) {
          const rkr = lightRatio(i, kUnit);
          const rwr = lightRatio(i, wUnit);
          if (!rkr || !rwr)
            warnings.push('no pin ratio to bring the roof references here');
          const kRaw = rkr ? scale(rk.lin, rkr) : rk.lin;
          const wRaw = rwr ? scale(rw.lin, rwr) : rw.lin;
          ref = {
            k: refOf(
              kRaw,
              b.roofGeom('F', featureId('F', 'roofF', kUnit), b.kRecipe),
              b.kRecipe,
            ),
            w: refOf(
              wRaw,
              b.roofGeom('F', featureId('F', 'roofF', wUnit), b.wRecipe),
              b.wRecipe,
            ),
          };
        } else
          warnings.push('no usable solo K and W roofs: single-point fallback');
        b.push(
          {
            id,
            unit: i,
            feature: 'roofF',
            photo: 'F',
            recipe,
            geometry: b.roofGeom('F', id, recipe),
            raw: s.lin,
            ref,
            orient: 'roof',
            sigmaBase: SIGMA.roof,
            warnings,
          },
          s,
        );
      }
    }
  }
}

function buildT(b: Builder, n: number): void {
  const { plan } = b;
  const order = (i: number) => nearest(i, n);
  const pins = n + 1;
  for (let i = 0; i < n; i++) {
    const recipe = unitRecipe(plan, i);
    for (const feature of ['top', 'roofT'] as const) {
      const id = featureId('T', feature, i);
      const s = b.sample('T', id);
      if (!s) continue;
      const warnings: string[] = [];
      const k = b.pickRef(
        'T',
        'K',
        order(i).map((j) => [featureId('T', 'baseK', j)]),
        warnings,
        'K',
      );
      // W: the pins on both sides of the unit (pin i on its left and pin i+1), then the next units' pairs
      const w = b.pickRef(
        'T',
        'W',
        order(i)
          .filter((j) => j < pins)
          .map((j) =>
            [j, j + 1]
              .filter((p) => p < pins)
              .map((p) => featureId('T', 'refW', p)),
          ),
        warnings,
        'W',
      );
      const ref: ObservationV2['ref'] =
        k && w
          ? {
              k: refOf(k.lin, b.baseKGeom(k.id), b.kRecipe),
              w: refOf(w.lin, b.pinTopGeom(w.id), b.wRecipe),
            }
          : null;
      b.push(
        {
          id,
          unit: i,
          feature,
          photo: 'T',
          recipe,
          geometry:
            feature === 'top'
              ? b.topGeom(id, recipe)
              : b.roofGeom('T', id, recipe),
          raw: s.lin,
          ref,
          orient: feature === 'top' ? 'top' : 'roof',
          sigmaBase: SIGMA.top,
          warnings,
        },
        s,
      );
    }
  }
  // ---- wedge: tile t over the K or W half base, referenced to the bare tile's halves of the same group
  plan.wedge.forEach((grp, gi) => {
    const rk = b.read('T', wedgeId('K', gi, 0));
    const rw = b.read('T', wedgeId('W', gi, 0));
    const okK = !refProblem(rk, 'K', true) ? rk : undefined;
    const okW = !refProblem(rw, 'W', true) ? rw : undefined;
    const recipe = solo(grp.slot);
    grp.tiles.forEach((t, ti) => {
      if (ti === 0) return;
      for (const half of ['K', 'W'] as const) {
        const id = wedgeId(half, gi, ti);
        const s = b.sample('T', id);
        if (!s) continue;
        const warnings: string[] = [];
        let ref: ObservationV2['ref'] = null;
        if (okK && okW)
          ref = {
            k: refOf(okK.lin, b.wedgeGeom(okK.id, 'K', 0), b.kRecipe),
            w: refOf(okW.lin, b.wedgeGeom(okW.id, 'W', 0), b.wRecipe),
          };
        else
          warnings.push(
            'no usable bare-tile references: single-point fallback',
          );
        b.push(
          {
            id,
            feature: half === 'K' ? 'wedgeK' : 'wedgeW',
            photo: 'T',
            recipe,
            geometry: b.wedgeGeom(id, half, t),
            raw: s.lin,
            ref,
            orient: 'top',
            sigmaBase: SIGMA.top,
            warnings,
          },
          s,
        );
      }
    });
  });
}

/**
 * Banded and old-plate observations as v2 observations: a face at the observation's angle, the legacy
 * mirror backing, readings already normalised to the fixed bases, so the references are the fixed bases
 * themselves (bare solo dark and white faces at 90 degrees). Round-trips the old normalised values:
 * raw = measuredLin, and q = (raw - K) / (W - K) with K, W = the legacy bases.
 */
export function legacyToV2(obs: Observation[], model: Model): ObservationV2[] {
  const dark = model.dark?.[0] ?? 3;
  const white = model.white?.[0] ?? 4;
  const geom = (theta: number): ObsGeometry => ({
    mode: 'face',
    theta,
    psi: 0,
    depth: model.depth,
    layer: model.layer,
    backing: { kind: 'mirror' },
  });
  const solid = (f: number): RecipeRef => ({ comps: [f], ratios: [1] });
  return obs.map((o, i) => {
    const feature: FeatureKind = o.angle >= 90 ? 'wall' : 'roofF';
    const orient: Orient = o.angle >= 90 ? 'wall' : 'roof';
    return {
      id: `legacy:${i}`,
      feature,
      photo: 'F',
      recipe: { comps: [...o.slots], ratios: [...o.ratios] },
      geometry: geom(o.angle),
      raw: [...o.measuredLin] as RGB,
      ref: {
        k: refOf([...DEFAULT_BLACK_BASE] as RGB, geom(90), solid(dark)),
        w: refOf([...DEFAULT_WHITE_BASE] as RGB, geom(90), solid(white)),
      },
      orient,
      sigma: SIGMA.face,
      warnings: [],
    };
  });
}
