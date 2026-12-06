// Photo quality for the v3 photos (WS3): an adapter that turns the projected feature boxes into the
// generic feature list of photoQualityFromFeatures (so every existing check runs), plus the v3-only checks.
// "nub N" in the shared messages means unit N of the plate (1-based); "pin N" a reference pin (global number, 1-based).
import { srgbToLinear } from '../../color';
import type { Box } from '../measure';
import {
  photoQualityFromFeatures,
  QUALITY,
  type NubGeom,
  type QualityIssue,
} from '../photoQuality';
import { cameraCentre, checkErrors, project, projectQuad } from './camera';
import { unitCorners, unitFrontY } from './layout';
import { pinGradient } from './measure';
import { pinPlace, piecePins } from './pins';
import { lumPercentile, p30Level, quadPixels } from './sample';
import type {
  CameraModel,
  ClickPoint,
  FeatureBox,
  PlateV3Plan,
  RawReading,
  V3,
  V3Photo,
} from './types';

/** Thresholds of the v3-only checks. */
export const V3_QUALITY = {
  /**
   * Camera fit, in px (a black window keeps a 0.5 mm margin, about 4.8 px in T and 5.8 px in F, and the
   * readability gate takes 2 px of it): fit RMS and the error of each held-out check corner.
   */
  fitRmsPx: 1.0,
  checkPx: 1.5,
  /** Camera-fit RMS as a fraction of the unit pitch at which the fit blocks instead of warning. */
  cameraBlock: 0.04,
  /** Degrees of yaw (camera off the plate's front normal, F only). */
  yawWarn: 9,
  /** p90 / p30 linear luminance of a top or roof box: a specular stripe lifts p90 above the p30 level. */
  glareRatio: 1.35,
  /** Bare W half of the wedge relative to the W pin top. */
  paperLow: 0.8,
  paperHigh: 1.25,
  /** Horizontal light gradient along a piece from the same-colour pins, fraction of the mean per 10 mm. */
  gradientWarn: 0.03,
  gradientBlock: 0.08,
  /** Camera elevation above the plate, degrees: F expects below, T above. */
  elevationSplit: 55,
} as const;

type Quad3 = [V3, V3, V3, V3];
type WithId = FeatureBox & { id: string };

const lerp3 = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Distance in px between the front-bottom left corners of two neighbouring units. */
function pitchPx(plan: PlateV3Plan, cam: CameraModel): number {
  const y = unitFrontY(plan, 0);
  const a = project(cam, [plan.units[0].x0, y, 1]);
  const b = project(cam, [plan.units[0].x0 + plan.geometry.pitch, y, 1]);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Axis-aligned px box with the quad's mean width and height around its centroid. */
function boxOf(cam: CameraModel, q: Quad3): Box {
  const p = projectQuad(cam, q);
  const cx = p.reduce((s, v) => s + v.x, 0) / 4;
  const cy = p.reduce((s, v) => s + v.y, 0) / 4;
  const w =
    (Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) +
      Math.hypot(p[2].x - p[3].x, p[2].y - p[3].y)) /
    2;
  const h =
    (Math.hypot(p[3].x - p[0].x, p[3].y - p[0].y) +
      Math.hypot(p[2].x - p[1].x, p[2].y - p[1].y)) /
    2;
  return { cx, cy, halfW: w / 2, halfH: h / 2 };
}

/** Split a quad (corners bl, br, tr, tl) into its lower and upper halves along the second edge. */
function halves(q: Quad3): [Quad3, Quad3] {
  const ml = lerp3(q[0], q[3], 0.5),
    mr = lerp3(q[1], q[2], 0.5);
  return [
    [q[0], q[1], mr, ml],
    [ml, mr, q[2], q[3]],
  ];
}

/**
 * The reference pins of a piece as NubGeom entries (ref 'K' or 'W', index = global pin number): the pin's wall box
 * for F, its top box for T. All of them are references; the shared checks take the median of a colour's pins.
 */
export function pinGeoms(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  cam: CameraModel,
  features: WithId[],
  piece = 0,
): NubGeom[] {
  const byId = new Map(features.map((f) => [f.id, f]));
  const g = plan.geometry;
  const out: NubGeom[] = [];
  for (const k of piecePins(plan, piece)) {
    const pp = pinPlace(plan, k);
    const box = byId.get(
      `${photo}:${photo === 'F' ? 'pinMid' : 'pinTop'}:${k}`,
    );
    if (!box) continue;
    const pts = [pp.x0, pp.x0 + pp.w].flatMap((x) =>
      [pp.y0, pp.y0 + g.ud].flatMap((y) =>
        [1, g.zTop].map((z) => project(cam, [x, y, z] as V3)),
      ),
    );
    const xs = pts.map((q) => q.x),
      ys = pts.map((q) => q.y);
    out.push({
      index: k,
      ref: pp.colour,
      centre: boxOf(cam, box.corners3d),
      footprint: {
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0: Math.min(...ys),
        y1: Math.max(...ys),
      },
      dia: Math.max(...xs) - Math.min(...xs),
    });
  }
  return out;
}

/** NubGeom-equivalent entries, one per unit of the photo's piece (see the module comment for the mapping). */
export function unitGeoms(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  cam: CameraModel,
  features: WithId[],
  piece = 0,
): NubGeom[] {
  const byId = new Map(features.map((f) => [f.id, f]));
  const front = photo === 'F';
  const out: NubGeom[] = [];
  const pitch = pitchPx(plan, cam);
  for (const i of plan.pieces[piece].units) {
    const centre = byId.get(`${photo}:${front ? 'wall' : 'top'}:${i}`);
    // the references are the nearest black and white pins of the same height and orientation
    const refs = centre?.refs;
    const k = refs && byId.get(refs.k);
    const w = refs && byId.get(refs.w);
    if (!centre || !k || !w) continue;
    const [wLow, wHigh] = halves(w.corners3d);
    const pts = unitCorners(plan, i).map((c) => project(cam, c));
    const xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y);
    out.push({
      index: i,
      centre: boxOf(cam, centre.corners3d),
      k: boxOf(cam, k.corners3d),
      w: boxOf(cam, w.corners3d),
      // the white pin box split in two: bottom half then top half (in y for T)
      wBottom: boxOf(cam, wLow),
      wTop: boxOf(cam, wHigh),
      footprint: {
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0: Math.min(...ys),
        y1: Math.max(...ys),
      },
      dia: Math.min(
        pitch * (plan.geometry.uw / plan.geometry.pitch),
        Math.max(...xs) - Math.min(...xs),
      ),
    });
  }
  return out;
}

/** Yaw and elevation of the camera relative to the row centre, degrees. */
export function cameraAngles(
  plan: PlateV3Plan,
  cam: CameraModel,
  piece = 0,
): { yaw: number; elevation: number } {
  const c = cameraCentre(cam);
  const pc = plan.pieces[piece];
  const wedge = pc.kind === 'wedge';
  const first = plan.units[pc.units[0] ?? 0],
    last = plan.units[pc.units[pc.units.length - 1] ?? 0];
  const mid: V3 = wedge
    ? [(pc.base.x0 + pc.base.x1) / 2, (pc.base.y0 + pc.base.y1) / 2, 0]
    : [
        (first.x0 + last.x0 + plan.geometry.uw) / 2,
        first.y0 + plan.geometry.ud / 2,
        plan.geometry.zW1,
      ];
  const dx = c[0] - mid[0],
    dy = c[1] - mid[1],
    dz = c[2] - mid[2];
  return {
    yaw: (Math.atan2(Math.abs(dx), -dy) * 180) / Math.PI,
    elevation: (Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  };
}

const lumLin = (lin: number[]): number => (lin[0] + lin[1] + lin[2]) / 3;

export interface CameraPrecision {
  ok: boolean;
  fitRms: number;
  /** px error of each held-out check corner, in order */
  checkErr: number[];
  /** what is wrong, in plain words (empty when ok) */
  problems: string[];
  /** what to re-click */
  retake: string;
}

/** The click-precision rule: fit RMS <= fitRmsPx and every held-out check corner <= checkPx. */
export function cameraPrecision(
  cam: CameraModel,
  checks?: ClickPoint[],
): CameraPrecision {
  const checkErr = checks ? checkErrors(cam, checks) : [];
  const bad = checkErr
    .map((e, i) => ({ e, i }))
    .filter((c) => c.e > V3_QUALITY.checkPx);
  const problems: string[] = [];
  const fitBad = cam.rmsPx > V3_QUALITY.fitRmsPx;
  if (fitBad)
    problems.push(
      `the fit points disagree with the plate geometry by ${cam.rmsPx.toFixed(2)} px RMS (limit ${V3_QUALITY.fitRmsPx} px)`,
    );
  for (const c of bad)
    problems.push(
      `check corner ${c.i + 1} lands ${c.e.toFixed(2)} px off (limit ${V3_QUALITY.checkPx} px)`,
    );
  const names = bad.map((c) => `check corner ${c.i + 1}`).join(' and ');
  const retake = bad.length
    ? `Click points off: re-click ${names} and the fit corners next to ${bad.length > 1 ? 'them' : 'it'}, zoomed in, onto the exact corner each names, then check the boxes sit inside their features.`
    : fitBad
      ? 'Click points off: re-click the fit corners zoomed in, dragging each marker onto the exact corner it names, then check the boxes sit inside their features.'
      : '';
  return {
    ok: !problems.length,
    fitRms: cam.rmsPx,
    checkErr,
    problems,
    retake,
  };
}

/** All quality checks of one v3 photo. */
export function qualityV3(
  plan: PlateV3Plan,
  photo: V3Photo,
  cam: CameraModel,
  features: WithId[],
  readings: RawReading[],
): QualityIssue[] {
  if (photo.id === 'B') return [];
  const issues: QualityIssue[] = [];
  const nubs = unitGeoms(plan, photo.id, cam, features, photo.piece);
  // the references are the pins: every W pin is a white and every K pin a black reference (see photoQuality)
  const pins = pinGeoms(plan, photo.id, cam, features, photo.piece);
  const rows = nubs.length ? [{ nubs, pins, refs: {}, label: 1 }] : [];
  issues.push(...photoQualityFromFeatures(photo.image, rows, { banded: true }));

  // camera fit: RMS of the fit points, and the held-out check corners
  const pitch = pitchPx(plan, cam);
  const rel = cam.rmsPx / Math.max(1e-6, pitch);
  const prec = cameraPrecision(cam, photo.checks);
  if (!prec.ok)
    issues.push({
      code: 'camera-fit',
      severity: rel > V3_QUALITY.cameraBlock ? 'block' : 'warn',
      nubs: [],
      value: Math.max(cam.rmsPx, ...prec.checkErr),
      message: `The clicked corners are not precise enough: ${prec.problems.join('; ')}. The sample boxes may land off their features.`,
      retake: prec.retake,
    });

  // wrong photo and yaw
  const { yaw, elevation } = cameraAngles(plan, cam, photo.piece);
  const wrong =
    photo.id === 'F'
      ? elevation > V3_QUALITY.elevationSplit
      : elevation < V3_QUALITY.elevationSplit;
  if (wrong)
    issues.push({
      code: 'wrong-photo',
      severity: 'block',
      nubs: [],
      value: elevation,
      message: `This looks like the ${photo.id === 'F' ? 'overhead' : 'front'} photo (the camera is ${Math.round(elevation)} degrees above the plate), but it was given as the ${photo.id === 'F' ? 'front (F)' : 'overhead (T)'} photo.`,
      retake: `Use this photo as the ${photo.id === 'F' ? 'overhead (T)' : 'front (F)'} photo, or retake it: front about 15 degrees above the plate, overhead straight down.`,
    });
  else if (photo.id === 'F' && yaw > V3_QUALITY.yawWarn)
    issues.push({
      code: 'yaw',
      severity: 'warn',
      nubs: [],
      value: yaw,
      message: `The camera is ${Math.round(yaw)} degrees off the plate's front (more than ${V3_QUALITY.yawWarn}), so the light seen by the unit walls varies along the row.`,
      retake:
        'Retake with the camera in front of the middle of the row, square to the plate.',
    });

  // glare on tops and roofs: the p90 level against the p30 level of each box
  const glare: number[] = [];
  let worst = 0;
  for (const f of features) {
    if (f.feature !== 'top' && f.feature !== 'roofT' && f.feature !== 'roofF')
      continue;
    const px = quadPixels(photo.image, projectQuad(cam, f.corners3d));
    if (px.n < 8) continue;
    const dec = (v: number) =>
      photo.raw && !px.linear ? v / 255 : srgbToLinear(v / 255);
    const ratio =
      dec(lumPercentile(px, 0.9)) / Math.max(1e-6, dec(p30Level(px)));
    worst = Math.max(worst, ratio);
    if (ratio > V3_QUALITY.glareRatio && f.unit !== undefined)
      glare.push(f.unit);
  }
  if (glare.length)
    issues.push({
      code: 'top-glare',
      severity: 'warn',
      nubs: Array.from(new Set(glare)).sort((a, b) => a - b),
      value: worst,
      message:
        'A reflection crosses the flat tops or roofs of some units; the 10-50th percentile statistic discards most of it but the readings are less certain.',
      retake:
        'Tilt the light, not the camera, so no lamp or window reflects off the tops and roofs.',
    });

  // paper under the plate (T, row pieces): the bare white half of the wedge is not on a row piece's photo, so
  // the wedge piece's photo compares its own bare white halves instead (they must agree across the groups)
  if (photo.id === 'T' && plan.pieces[photo.piece].kind === 'wedge') {
    const lums = plan.wedge
      .map((_, g) => readings.find((r) => r.id === `T:wedgeW:${g}:0`))
      .filter((r) => r && r.n > 0)
      .map((r) => lumLin(r!.lin));
    if (lums.length > 1) {
      const ratio = Math.min(...lums) / Math.max(1e-6, Math.max(...lums));
      if (ratio < V3_QUALITY.paperLow)
        issues.push({
          code: 'paper-under-plate',
          severity: 'warn',
          nubs: [],
          value: ratio,
          message: `The bare white halves of the wedge strip differ by ${Math.round((1 - ratio) * 100)}% along the strip. They are translucent, so uneven paper or light under the plate changes them.`,
          retake:
            'Lay the plate on plain white printer paper, with some paper visible around it, light it evenly, and retake the overhead photo.',
        });
    }
  }

  // horizontal light gradient along the piece, from the same-colour pins (interpolated by the references)
  if (plan.pieces[photo.piece].kind === 'row') {
    const read = (id: string) => readings.find((r) => r.id === id);
    const feature = photo.id === 'F' ? 'pinMid' : 'pinTop';
    // the black pins are dark: their reading is mostly flare, so only the white pins decide
    const g = pinGradient(
      plan,
      read,
      photo.id as 'F' | 'T',
      feature,
      'W',
      photo.piece,
    );
    if (g !== undefined && Math.abs(g) > V3_QUALITY.gradientWarn)
      issues.push({
        code: 'lighting-gradient',
        severity: Math.abs(g) > V3_QUALITY.gradientBlock ? 'block' : 'warn',
        nubs: [],
        value: Math.abs(g),
        message: `The light changes by ${(Math.abs(g) * 100).toFixed(1)}% per 10 mm along this piece on the white pins (${g > 0 ? 'brighter to the right' : 'darker to the right'}). The references are interpolated between the pins, which corrects a steady gradient but not a bend.`,
        retake:
          'Light the plate evenly from straight above the camera, with no lamp or window to one side.',
      });
  }

  // vertical light from the pins (F only)
  if (photo.id === 'F') {
    const devs: number[] = [];
    for (const k of piecePins(plan, photo.piece)) {
      if (pinPlace(plan, k).colour !== 'W') continue;
      const m = readings.find((r) => r.id === `F:pinMid:${k}`);
      const l = readings.find((r) => r.id === `F:pinLow:${k}`);
      if (m?.n && l?.n)
        devs.push(
          Math.max(
            ...m.lin.map((v, c) => Math.abs(v / Math.max(1e-6, l.lin[c]) - 1)),
          ),
        );
    }
    if (devs.length) {
      const dev = devs.sort((a, b) => a - b)[devs.length >> 1];
      if (dev > QUALITY.verticalWarn)
        issues.push({
          code: 'lighting-gradient',
          severity: dev > QUALITY.verticalBlock ? 'block' : 'warn',
          nubs: [],
          value: dev,
          message: `The light changes strongly with height on the white pins (${Math.round(dev * 100)}% between their lower and upper parts), more than the per-unit vertical ratio can fix.`,
          retake:
            'Light the plate from straight above the camera so the top and bottom of the units get the same light; avoid a low lamp in front.',
        });
    }
  }
  return issues;
}
