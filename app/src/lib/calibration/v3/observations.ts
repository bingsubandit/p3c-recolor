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
import { BASE_Z, PIN_OF, featureId, layoutBoxes } from './layout';
import { pinPlace, piecePins, type PinColour } from './pins';
import { cameraCentre } from './camera';
import type {
  FeatureKind,
  MeasuredV3,
  ObsReference,
  ObservationV2,
  Orient,
  PhotoId,
  PlateV3Plan,
  RawReading,
  UnitSpec,
  V3,
  WindowUncertainty,
} from './types';
import { WEDGE_FAR, WEDGE_NEAR, wedgeId } from './wedge';

/** A window is excluded above this sigma (dE00). */
const EXCLUDE_SIGMA = 2.5;

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export interface PinReference {
  reading: RawReading;
  /** Reading ids the value was made from, nearest to the unit first. */
  ids: string[];
  /** True when the unit lies outside the pins used (end of the piece): the value is extrapolated. */
  extrapolated: boolean;
}

/**
 * The reference of a unit patch of colour K or W: the reading of the pins of that colour on the unit's piece
 * (feature = the pin feature of the patch's height and orientation, see layout.PIN_OF), interpolated linearly in x
 * to the unit's middle from the nearest pins on either side (same-colour pins stand two positions apart in the
 * 'alternate' layout, so this follows a horizontal light gradient); at a piece end, extrapolated from the two
 * nearest on one side. `usable` filters pin readings (clipped, crushed ...).
 */
function pinReference(
  plan: PlateV3Plan,
  read: (id: string) => RawReading | undefined,
  photo: PhotoId,
  feature: FeatureKind,
  colour: PinColour,
  unit: number,
  usable: (r: RawReading | undefined) => boolean = (r) => !!r && r.n > 0,
): PinReference | undefined {
  const u = plan.units[unit];
  const x = u.x0 + plan.geometry.uw / 2;
  const pts = piecePins(plan, u.piece)
    .map((k) => {
      const p = pinPlace(plan, k);
      const id = `${photo}:${feature}:${k}`;
      return { id, x: p.x0 + p.w / 2, c: p.colour, r: read(id) };
    })
    .filter((p) => p.c === colour && usable(p.r)) as {
    id: string;
    x: number;
    r: RawReading;
  }[];
  const left = pts.filter((p) => p.x <= x).sort((a, b) => b.x - a.x);
  const right = pts.filter((p) => p.x > x).sort((a, b) => a.x - b.x);
  let lin: RGB,
    used: typeof pts,
    extrapolated = false;
  if (left.length && right.length) {
    const [a, b] = [left[0], right[0]];
    lin = mix(a.r.lin, b.r.lin, (x - a.x) / (b.x - a.x));
    used = [a, b];
  } else {
    const side = (left.length ? left : right).slice(0, 2);
    if (!side.length) return undefined;
    extrapolated = true;
    if (side.length === 1) {
      lin = side[0].r.lin;
      used = side;
    } else {
      const [a, b] = side;
      lin = mix(a.r.lin, b.r.lin, (x - a.x) / (b.x - a.x));
      // never below zero: a steep local trend must not flip a reference
      if (lin.some((v) => !(v > 0))) lin = a.r.lin;
      used = side;
    }
  }
  const rs = used.map((p) => p.r);
  return {
    reading: {
      id: `${photo}:${feature}:${colour}@${unit}`,
      lin,
      n: Math.min(...rs.map((r) => r.n)),
      clipFrac: Math.max(...rs.map((r) => r.clipFrac)),
      crushFrac: Math.max(...rs.map((r) => r.crushFrac)),
      spread: Math.max(...rs.map((r) => r.spread)),
    },
    // nearest pin first (the geometry of the reference is taken from it)
    ids: [...used]
      .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))
      .map((p) => p.id),
    extrapolated,
  };
}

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

/** The measured photos: each photo shows one piece (MeasuredV3.piece), so a type may have one photo per piece. */
type Photos = {
  F?: MeasuredV3 | MeasuredV3[];
  T?: MeasuredV3 | MeasuredV3[];
};
const listOf = (m: MeasuredV3 | MeasuredV3[] | undefined): MeasuredV3[] =>
  m === undefined ? [] : Array.isArray(m) ? m : [m];

const solo = (slot: number): RecipeRef => ({ comps: [slot - 1], ratios: [1] });
const unitRecipe = (plan: PlateV3Plan, i: number): RecipeRef => ({
  comps: plan.units[i].recipe.slots.map((s) => s - 1),
  ratios: [...plan.units[i].recipe.ratios],
});
const round2 = (v: number): number => Math.round(v * 100) / 100 + 0;
const mean = (v: RGB): number => (v[0] + v[1] + v[2]) / 3;

/** Reading usable as a reference: present, not clipped, and (K only) really dark unless the K is translucent. */
export function refProblem(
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

export class Builder {
  obs: ObservationV2[] = [];
  dropped: { id: string; reason: string }[] = [];
  readonly wallDepth: number;
  readonly interior: 'cavity' | 'mirror';
  readonly paperR: number;
  readonly kRecipe: RecipeRef;
  readonly wRecipe: RecipeRef;
  private byId: Record<string, Map<string, RawReading>> = {};
  /** Window uncertainties of the robust pipeline (robust.ts), by feature id. */
  private uncertainty: Record<string, Map<string, WindowUncertainty>> = {};
  /** Camera centre per photo type and piece (plate mm). */
  private centre: Partial<Record<PhotoId, Map<number, V3>>> = {};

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
      const ms = listOf(photos[p]);
      if (!ms.length) continue;
      // ids carry the plate's global unit and pin numbers, so the readings of all pieces share one map
      this.byId[p] = new Map(
        ms.flatMap((m) => m.readings.map((r) => [r.id, r] as const)),
      );
      this.uncertainty[p] = new Map(
        ms.flatMap((m) => Object.entries(m.uncertainty ?? {})),
      );
      this.centre[p] = new Map(
        ms.map((m) => [m.piece, cameraCentre(m.camera)]),
      );
    }
  }

  read(photo: PhotoId, id: string): RawReading | undefined {
    return this.byId[photo]?.get(id);
  }

  /** The propagated uncertainty of a window (robust pipeline), if the photo went through it. */
  window(photo: PhotoId, id: string): WindowUncertainty | undefined {
    return this.uncertainty[photo]?.get(id);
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
    const c = this.centre[photo]?.get(box?.piece ?? 0);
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

  /**
   * Top shell of 1.0 mm over the tower's cavity. The real column is the 6 mm cavity (z zW1 + shell to zTop - shell)
   * over the 1 mm floor and the K|W cores (not the 10 mm down to the base the first draft assumed); the 1D backing
   * below the floor stays the K base over the paper, as the K|W split of the cores has no 1D form (see
   * project/research/lateral-leakage.md).
   */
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
        gap: g.zTop - g.zW1 - 2 * depth,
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
    // the window's propagated uncertainty adds in quadrature (robust pipeline)
    const wu = this.window(o.photo, o.id);
    if (wu) {
      sigma = Math.hypot(sigma, wu.sigma);
      if (wu.status === 'weighted')
        warnings.push(`light uncertainty ${wu.sigma.toFixed(1)} dE00`);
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

  /** The geometry of a pin patch used as a reference: solid K or W, a face (wall or 45 degree roof) or a top. */
  pinGeom(photo: PhotoId, id: string, feature: FeatureKind): ObsGeometry {
    if (feature === 'pinTop') return this.pinTopGeom(id);
    if (feature === 'pinRoofF' || feature === 'pinRoofT')
      return {
        ...this.coreGeom(photo, id),
        theta: 45,
        psi: this.facePsi(photo, id, 45),
      };
    return this.coreGeom(photo, id);
  }

  /**
   * The K and W references of a unit patch: the pins of the patch's height and orientation (layout.PIN_OF), each
   * colour interpolated in x between its nearest pins (measure.pinReference). Null with a warning when either is
   * missing.
   */
  unitRef(
    photo: 'F' | 'T',
    feature: FeatureKind,
    unit: number,
    warnings: string[],
  ): ObservationV2['ref'] {
    // paper path: the readings are already corrected by the paper, there is no pin pair (single-point fallback)
    const piece = this.plan.units[unit].piece;
    if (
      listOf(this.photos[photo]).some(
        (m) => m.piece === piece && m.normalisation,
      )
    )
      return null;
    const pf = PIN_OF[feature]!;
    const get = (colour: 'K' | 'W') =>
      pinReference(
        this.plan,
        (id) => this.read(photo, id),
        photo,
        pf,
        colour,
        unit,
        (r) => !refProblem(r, colour, this.plan.refTranslucent),
      );
    const k = get('K'),
      w = get('W');
    for (const [c, r] of [
      ['K', k],
      ['W', w],
    ] as const) {
      if (!r) warnings.push(`no usable ${c} pin reference`);
      else if (r.extrapolated)
        warnings.push(`${c} pin reference extrapolated past the end pins`);
    }
    if (!k || !w) return null;
    return {
      k: refOf(k.reading.lin, this.pinGeom(photo, k.ids[0], pf), this.kRecipe),
      w: refOf(w.reading.lin, this.pinGeom(photo, w.ids[0], pf), this.wRecipe),
    };
  }

  /** The sample reading of an observation, or drop it. */
  sample(photo: PhotoId, id: string): RawReading | undefined {
    const r = this.read(photo, id);
    if (!r || !r.n) {
      this.drop(id, 'no reading');
      return undefined;
    }
    if (this.window(photo, id)?.status === 'excluded') {
      this.drop(
        id,
        `light uncertainty ${this.window(photo, id)!.sigma.toFixed(1)} dE00 is above ${EXCLUDE_SIGMA}`,
      );
      return undefined;
    }
    if (r.clipFrac > CLIP_DROP) {
      this.drop(id, 'more than half the pixels are clipped');
      return undefined;
    }
    return r;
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
  if (photos.F) buildF(b);
  if (photos.T) buildT(b);
  return { obs: b.obs, dropped: b.dropped };
}

/** Units on the pieces that have a photo of this type. */
const photographed = (b: Builder, photo: 'F' | 'T'): UnitSpec[] => {
  const have = new Set(listOf(b.photos[photo]).map((m) => m.piece));
  return b.plan.units.filter((u) => have.has(u.piece));
};

/**
 * Front photos: per unit the wall, the two skins and the front roof. Every patch is referenced to the black and
 * white pin faces of the same height and orientation (no vertical rescaling), interpolated along the piece.
 */
function buildF(b: Builder): void {
  for (const u of photographed(b, 'F')) {
    const i = u.index;
    const recipe = unitRecipe(b.plan, i);
    for (const feature of ['wall', 'skinK', 'skinW', 'roofF'] as const) {
      const id = featureId('F', feature, i);
      const s = b.sample('F', id);
      if (!s) continue;
      const warnings: string[] = [];
      const ref = b.unitRef('F', feature, i, warnings);
      b.push(
        {
          id,
          unit: i,
          piece: u.piece,
          feature,
          photo: 'F',
          recipe,
          geometry:
            feature === 'wall'
              ? b.wallGeom(id, recipe)
              : feature === 'roofF'
                ? b.roofGeom('F', id, recipe)
                : b.skinGeom(id, feature === 'skinK' ? 'K' : 'W'),
          raw: s.lin,
          ref,
          orient: feature === 'roofF' ? 'roof' : 'wall',
          sigmaBase: feature === 'roofF' ? SIGMA.roof : SIGMA.face,
          warnings,
        },
        s,
      );
    }
  }
}

function buildT(b: Builder): void {
  const { plan } = b;
  for (const u of photographed(b, 'T')) {
    const i = u.index;
    const recipe = unitRecipe(plan, i);
    for (const feature of ['top', 'roofT'] as const) {
      const id = featureId('T', feature, i);
      const s = b.sample('T', id);
      if (!s) continue;
      const warnings: string[] = [];
      const ref = b.unitRef('T', feature, i, warnings);
      b.push(
        {
          id,
          unit: i,
          piece: u.piece,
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
            piece: plan.pieces.findIndex((p) => p.kind === 'wedge'),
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
