// Photo quality for the v3 photos (WS3): an adapter that turns the projected feature boxes into the
// generic feature list of photoQualityFromFeatures (so every existing check runs), plus the v3-only checks.
// "nub N" in the shared messages means unit N of the plate (1-based).
import { srgbToLinear } from '../../color';
import type { Box } from '../measure';
import {
  photoQualityFromFeatures,
  QUALITY,
  type NubGeom,
  type QualityIssue,
} from '../photoQuality';
import { cameraCentre, project, projectQuad } from './camera';
import { unitCorners, unitFrontY } from './layout';
import { lumPercentile, p30Level, quadPixels } from './sample';
import type {
  CameraModel,
  FeatureBox,
  PlateV3Plan,
  RawReading,
  V3,
  V3Photo,
} from './types';

/** Thresholds of the v3-only checks. */
export const V3_QUALITY = {
  /** Camera-fit reprojection RMS as a fraction of the unit pitch in px. */
  cameraWarn: 0.015,
  cameraBlock: 0.04,
  /** Degrees of yaw (camera off the plate's front normal, F only). */
  yawWarn: 9,
  /** p90 / p30 linear luminance of a top or roof box: a specular stripe lifts p90 above the p30 level. */
  glareRatio: 1.35,
  /** Bare W half of the wedge relative to the W pin top. */
  paperLow: 0.8,
  paperHigh: 1.25,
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
  const y = unitFrontY(plan);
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

/** NubGeom-equivalent entries, one per unit of the photo (see the module comment for the mapping). */
export function unitGeoms(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  cam: CameraModel,
  features: WithId[],
): NubGeom[] {
  const byId = new Map(features.map((f) => [f.id, f]));
  const front = photo === 'F';
  const out: NubGeom[] = [];
  const pitch = pitchPx(plan, cam);
  plan.units.forEach((u, i) => {
    const centre = byId.get(`${photo}:${front ? 'wall' : 'top'}:${i}`);
    const k = byId.get(`${photo}:${front ? 'refK' : 'baseK'}:${i}`);
    const w = byId.get(`${photo}:refW:${i}`);
    if (!centre || !k || !w) return;
    const [wLow, wHigh] = halves(w.corners3d);
    const pts = unitCorners(plan, i).map((c) => project(cam, c));
    const xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y);
    const solo = u.recipe.slots.length === 1 ? u.recipe.slots[0] : undefined;
    out.push({
      index: i,
      // the solo K and solo W units are the plate's reference nubs (their walls are bare reference material)
      ref: solo === plan.refK ? 'K' : solo === plan.refW ? 'W' : undefined,
      centre: boxOf(cam, centre.corners3d),
      k: boxOf(cam, k.corners3d),
      w: boxOf(cam, w.corners3d),
      // for F the pin-less refW is the z 5-7 box: bottom half then top half; for T the pin top is split in y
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
  });
  return out;
}

/** Yaw and elevation of the camera relative to the row centre, degrees. */
export function cameraAngles(
  plan: PlateV3Plan,
  cam: CameraModel,
): { yaw: number; elevation: number } {
  const c = cameraCentre(cam);
  const first = plan.units[0],
    last = plan.units[plan.units.length - 1];
  const mid: V3 = [
    (first.x0 + last.x0 + plan.geometry.uw) / 2,
    unitFrontY(plan) + plan.geometry.ud / 2,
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
  const nubs = unitGeoms(plan, photo.id, cam, features);
  const refs = {
    black: nubs.find((n) => n.ref === 'K')?.index,
    white: nubs.find((n) => n.ref === 'W')?.index,
  };
  const rows = nubs.length ? [{ nubs, refs, label: 1 }] : [];
  issues.push(...photoQualityFromFeatures(photo.image, rows, { banded: true }));

  // camera fit
  const pitch = pitchPx(plan, cam);
  const rel = cam.rmsPx / Math.max(1e-6, pitch);
  if (rel > V3_QUALITY.cameraWarn)
    issues.push({
      code: 'camera-fit',
      severity: rel > V3_QUALITY.cameraBlock ? 'block' : 'warn',
      nubs: [],
      value: rel,
      message: `The clicked points do not agree with the plate geometry (reprojection error ${cam.rmsPx.toFixed(1)} px, ${(rel * 100).toFixed(1)}% of a unit pitch), so the sample boxes may land off their features.`,
      retake:
        'Click points off: drag each marker onto the exact corner it names, then check the boxes sit inside their features.',
    });

  // wrong photo and yaw
  const { yaw, elevation } = cameraAngles(plan, cam);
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
    const dec = (v: number) => (photo.raw ? v / 255 : srgbToLinear(v / 255));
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

  // paper under the plate (T only)
  if (photo.id === 'T') {
    const wedge = readings.find((r) => r.id === 'T:wedgeW:0:0');
    const pins = readings.filter((r) => r.id.startsWith('T:refW:') && r.n > 0);
    if (wedge?.n && pins.length) {
      const pinLum = pins.map((r) => lumLin(r.lin)).sort((a, b) => a - b);
      const ratio =
        lumLin(wedge.lin) / Math.max(1e-6, pinLum[pinLum.length >> 1]);
      if (ratio < V3_QUALITY.paperLow || ratio > V3_QUALITY.paperHigh)
        issues.push({
          code: 'paper-under-plate',
          severity: 'warn',
          nubs: [],
          value: ratio,
          message: `The bare white half of the wedge strip reads ${Math.round(ratio * 100)}% of the white pins. It is translucent, so whatever lies under the plate changes it.`,
          retake:
            'Lay the plate on plain white printer paper, with some paper visible around it, and retake the overhead photo.',
        });
    }
  }

  // vertical light from the pins (F only)
  if (photo.id === 'F') {
    const devs: number[] = [];
    for (let k = 0; k <= plan.units.length; k++) {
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
