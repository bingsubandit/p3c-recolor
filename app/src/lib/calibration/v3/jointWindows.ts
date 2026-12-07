// Windows of the joint photometric likelihood (fitv2/joint.ts): every window of every photo (frame), the unit patches
// and the W and K pins alike, as a raw decoded-linear mean with the recipe and geometry the optics predict for it. No
// normalisation, no field fit and no sigma budget happens here: those are estimated together with the optics.
// Hard exclusion is only for lost data (clipped, crushed, unreadable) and for the user's own exclusions.
import { Builder, CLIP_DROP, CLIP_WARN, CRUSH_WARN } from './observations';
import type { BuildOptions } from './observations';
import { adjacentPins, pinPlace, piecePins } from './pins';
import type {
  FeatureBox,
  FeatureKind,
  JointClass,
  JointWindow,
  MeasuredV3,
  Orient,
  PlateV3Plan,
  RawReading,
} from './types';
import type { ObsGeometry, RecipeRef } from '../../lightmodel/v2/types';
import type { RGB } from '../../color';
import { WEDGE_FAR } from './wedge';

/** One measured photo (frame) of a view of a piece. */
export interface JointFrame {
  photo: 'F' | 'T';
  frame: number;
  m: MeasuredV3;
}

export interface JointWindowOptions extends BuildOptions {
  /** Window ids the user excluded (box ids, as in the readings). */
  exclude?: Iterable<string>;
}

export interface JointBuild {
  windows: JointWindow[];
  dropped: { id: string; photoKey: string; reason: string }[];
}

const UNIT_OF_PIN: Partial<Record<FeatureKind, FeatureKind>> = {
  pinTop: 'top',
  pinRoofT: 'roofT',
  pinMid: 'wall',
  pinLow: 'skinW',
  pinRoofF: 'roofF',
};
const ROOF = new Set<FeatureKind>(['roofF', 'roofT', 'pinRoofF', 'pinRoofT']);
const isPin = (f: FeatureKind) => f.startsWith('pin');

const centreOf = (f: FeatureBox): [number, number, number] => [
  f.corners3d.reduce((s, p) => s + p[0], 0) / 4,
  f.corners3d.reduce((s, p) => s + p[1], 0) / 4,
  f.corners3d.reduce((s, p) => s + p[2], 0) / 4,
];

interface Surface {
  recipe: RecipeRef;
  geometry: ObsGeometry;
  orient: Orient;
  role: JointWindow['role'];
  cls: JointClass;
}

/** Recipe and geometry of a box, or undefined for boxes the joint model does not use (the K base cells). */
function surfaceOf(
  plan: PlateV3Plan,
  b: Builder,
  f: FeatureBox & { id: string },
): Surface | undefined {
  const i = f.unit ?? 0;
  const feature = f.feature;
  if (feature === 'base') return undefined;
  if (feature === 'wedgeK' || feature === 'wedgeW') {
    const half = feature === 'wedgeK' ? 'K' : 'W';
    const grp = plan.wedge[f.group ?? 0];
    const t = grp.tiles[f.tile ?? 0];
    const bare = (f.tile ?? 0) === 0;
    return {
      recipe: bare ? (half === 'K' ? b.kRecipe : b.wRecipe) : solo(grp.slot),
      geometry: b.wedgeGeom(f.id, half, t),
      orient: 'top',
      role: bare ? half : 'sample',
      cls: bare ? (half === 'K' ? 'pinK' : 'pinW') : 'wedge',
    };
  }
  if (isPin(feature)) {
    const colour = pinPlace(plan, i).colour;
    return {
      recipe: colour === 'K' ? b.kRecipe : b.wRecipe,
      geometry: b.pinGeom(f.photo, f.id, feature),
      orient:
        feature === 'pinTop' ? 'top' : ROOF.has(feature) ? 'roof' : 'wall',
      role: colour,
      cls: colour === 'K' ? 'pinK' : 'pinW',
    };
  }
  const recipe: RecipeRef = {
    comps: plan.units[i].recipe.slots.map((s) => s - 1),
    ratios: [...plan.units[i].recipe.ratios],
  };
  switch (feature) {
    case 'wall':
      return {
        recipe,
        geometry: b.wallGeom(f.id, recipe),
        orient: 'wall',
        role: 'sample',
        cls: 'wall',
      };
    case 'skinK':
    case 'skinW':
      return {
        recipe,
        geometry: b.skinGeom(f.id, feature === 'skinK' ? 'K' : 'W'),
        orient: 'wall',
        role: 'sample',
        cls: 'wall',
      };
    case 'roofF':
    case 'roofT':
      return {
        recipe,
        geometry: b.roofGeom(f.photo === 'F' ? 'F' : 'T', f.id, recipe),
        orient: 'roof',
        role: 'sample',
        cls: 'roof',
      };
    case 'top':
      return {
        recipe,
        geometry: b.topGeom(f.id, recipe),
        orient: 'top',
        role: 'sample',
        cls: 'top',
      };
    default:
      return undefined;
  }
}

const solo = (slot: number): RecipeRef => ({ comps: [slot - 1], ratios: [1] });

const mean3 = (v: RGB): number => (v[0] + v[1] + v[2]) / 3;
const STAT_FLOOR_REL = 0.003;
const PIX_CORR = 6;

/** Field group: roofs have their own scale, everything else on the photo shares the wall / top group. */
const groupOf = (f: FeatureKind): number => (ROOF.has(f) ? 1 : 0);

/**
 * The joint windows of the measured frames. Geometry comes from the first frame of each view and piece (the frames
 * of one photo differ by a few centimetres of camera position).
 */
export function buildJointWindows(
  plan: PlateV3Plan,
  frames: JointFrame[],
  opts: JointWindowOptions = {},
): JointBuild {
  const first = (photo: 'F' | 'T') => {
    const byPiece = new Map<number, MeasuredV3>();
    for (const fr of frames)
      if (fr.photo === photo && !byPiece.has(fr.m.piece))
        byPiece.set(fr.m.piece, fr.m);
    return [...byPiece.values()];
  };
  const b = new Builder(plan, { F: first('F'), T: first('T') }, opts);
  const excluded = new Set(opts.exclude ?? []);
  const out: JointWindow[] = [];
  const dropped: JointBuild['dropped'] = [];
  for (const fr of frames) {
    const m = fr.m;
    const photoKey = `${fr.photo}${m.piece}.${fr.frame}`;
    const pc = plan.pieces[m.piece];
    const byId = new Map(m.readings.map((r) => [r.id, r]));
    const boxes = m.features as (FeatureBox & { id: string })[];
    // field coordinates: u along the piece in [-1, 1]
    let xMid = 0,
      half = 1;
    if (pc.kind === 'row') {
      const pins = piecePins(plan, m.piece).map((k) => pinPlace(plan, k));
      const xa = pins[0].x0 + pins[0].w / 2;
      const xb = pins[pins.length - 1].x0 + pins[pins.length - 1].w / 2;
      xMid = (xa + xb) / 2;
      half = Math.max(1e-6, (xb - xa) / 2);
    } else {
      const xs = boxes.map((f) => centreOf(f)[0]);
      xMid = (Math.min(...xs) + Math.max(...xs)) / 2;
      half = Math.max(1e-6, (Math.max(...xs) - Math.min(...xs)) / 2);
    }
    void WEDGE_FAR;
    const pinNbrs = new Map<number, number[]>();
    for (const i of pc.units) {
      const { left, right } = adjacentPins(plan, i);
      for (const k of [left, right])
        pinNbrs.set(k, [...(pinNbrs.get(k) ?? []), i]);
    }
    const wins: JointWindow[] = [];
    for (const f of boxes) {
      const s = surfaceOf(plan, b, f);
      if (!s) continue;
      const r: RawReading | undefined = byId.get(f.id);
      const drop = (reason: string) =>
        dropped.push({ id: f.id, photoKey, reason });
      if (excluded.has(f.id)) {
        drop('excluded by the user');
        continue;
      }
      if (!r || !r.n) {
        drop('no reading');
        continue;
      }
      // W pins are read in the central half of their face (away from the neighbours)
      const c = s.role === 'W' && r.central && r.central.n >= 8 ? r.central : r;
      const clip = c.clipFrac;
      if (clip > (s.role === 'sample' ? CLIP_DROP : CLIP_WARN)) {
        drop('clipped');
        continue;
      }
      const isK = s.role === 'K' || f.feature === 'skinK';
      if (!isK && r.crushFrac > CRUSH_WARN) {
        drop('crushed');
        continue;
      }
      if (!(mean3(c.lin) > 0)) {
        drop('unreadable');
        continue;
      }
      const ctr = centreOf(f);
      wins.push({
        id: f.id,
        photoKey,
        photo: fr.photo,
        piece: m.piece,
        frame: fr.frame,
        feature: f.feature,
        role: s.role,
        recipe: s.recipe,
        geometry: s.geometry,
        orient: s.orient,
        cls: s.cls,
        group: pc.kind === 'row' ? groupOf(f.feature) : 0,
        u: (ctr[0] - xMid) / half,
        z: ctr[2],
        raw: [...c.lin] as RGB,
        statRel: Math.hypot(
          Math.max(
            STAT_FLOOR_REL,
            r.spread / Math.sqrt(Math.max(1, r.n / PIX_CORR)),
          ),
          r.geom ?? 0,
        ),
        n: r.n,
        clipFrac: clip,
        crushFrac: r.crushFrac,
        glare: r.glare,
      });
    }
    // bleed regressor of the W pins: how dark their neighbouring units read relative to the pin
    const byWinId = new Map(wins.map((w) => [w.id, w]));
    for (const w of wins) {
      if (w.role !== 'W' || !isPin(w.feature)) continue;
      const uf = UNIT_OF_PIN[w.feature];
      const k = Number(w.id.split(':')[2]);
      if (!uf) continue;
      const rel: RGB[] = [];
      for (const i of pinNbrs.get(k) ?? []) {
        const n = byWinId.get(`${fr.photo}:${uf}:${i}`);
        if (!n || n.clipFrac > 0.3) continue;
        rel.push([0, 1, 2].map((ch) => n.raw[ch] / w.raw[ch]) as RGB);
      }
      if (rel.length)
        w.dark = [0, 1, 2].map((ch) =>
          Math.min(
            1,
            Math.max(0, 1 - rel.reduce((s, v) => s + v[ch], 0) / rel.length),
          ),
        ) as RGB;
    }
    out.push(...wins);
  }
  return { windows: out, dropped };
}
