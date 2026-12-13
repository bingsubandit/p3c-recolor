// Raw readings of the v3 features (WS3). No normalisation happens here: WS5 pairs the readings with their
// references. Frozen at gate G1 (box positions, p30 statistic, click scheme); only bug fixes after that.
import { fitCamera, projectQuad } from './camera';
import { layoutBoxes } from './layout';
import { adjacentPins, pinPlace, piecePins, type PinColour } from './pins';
import { paperNormalise, readPaperStrip, type PaperAnchor } from './paper';
import { qualityV3 } from './quality';
import { glareStats, quadPixels, statOf } from './sample';
import type {
  FeatureBox,
  FeatureKind,
  CameraModel,
  MeasuredV3,
  V3,
  PhotoId,
  PlateV3Plan,
  RawReading,
  V3Photo,
} from './types';
import type { RGB } from '../../color';
import { checkRegistration, type RegistrationReport } from './registration';

/** Number of clicks the scheme asks for, per photo of one piece (clickTargets). */
export const CLICKS_REQUIRED: Record<'F' | 'T', number> = { F: 6, T: 6 };

/** Step in px of the finite-difference gradient of a window's reading. */
const GEOM_STEP = 2;
const GEOM_DRAWS = 12;

/** Small deterministic generator for the placement draws. */
function lcg(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return (a + 0.5) / 4294967296;
  };
}

/**
 * Where each window lands, as a standard deviation in px (x, y): the clicks are perturbed by their noise
 * (ClickPoint.sigma, default 1 px), the camera is refitted, and the window centres are projected again (a Monte
 * Carlo over the clicks). A square-on front view amplifies click noise about threefold.
 */
export function placementSigma(
  photo: V3Photo,
  camera: CameraModel,
  features: (FeatureBox & { id: string })[],
  model?: 'pinhole' | 'dlt',
): Map<string, { x: number; y: number }> {
  const rand = lcg(photo.clicks.length * 7919 + Math.round(camera.P[0] * 1e3));
  const gauss = () =>
    Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
  const centre = (cam: CameraModel, f: FeatureBox) => {
    const q = projectQuad(cam, f.corners3d);
    return {
      x: q.reduce((s, p) => s + p.x, 0) / 4,
      y: q.reduce((s, p) => s + p.y, 0) / 4,
    };
  };
  const nominal = features.map((f) => centre(camera, f));
  const sums = features.map(() => ({ x: 0, y: 0 }));
  let used = 0;
  for (let d = 0; d < GEOM_DRAWS; d++) {
    const pts = photo.clicks.map((c) => ({
      ...c,
      px: {
        x: c.px.x + gauss() * (c.sigma ?? 1),
        y: c.px.y + gauss() * (c.sigma ?? 1),
      },
    }));
    let cam: CameraModel;
    try {
      cam = fitCamera(
        pts,
        model === 'dlt'
          ? undefined
          : {
              principal: {
                x: photo.image.width / 2,
                y: photo.image.height / 2,
              },
            },
      );
    } catch {
      continue;
    }
    features.forEach((f, i) => {
      const c = centre(cam, f);
      sums[i].x += (c.x - nominal[i].x) ** 2;
      sums[i].y += (c.y - nominal[i].y) ** 2;
    });
    used++;
  }
  const out = new Map<string, { x: number; y: number }>();
  if (!used) return out;
  features.forEach((f, i) =>
    out.set(f.id, {
      x: Math.sqrt(sums[i].x / used),
      y: Math.sqrt(sums[i].y / used),
    }),
  );
  return out;
}

/** The pin window with its x extent cut to the central 50% of the pin's face width. */
export function centralQuad(
  plan: PlateV3Plan,
  f: FeatureBox,
): [V3, V3, V3, V3] {
  const k = f.unit ?? 0;
  const pp = pinPlace(plan, k);
  const xc = pp.x0 + pp.w / 2;
  const lo = xc - pp.w / 4,
    hi = xc + pp.w / 4;
  const c = f.corners3d;
  // corners 0 and 3 are on the left edge, 1 and 2 on the right (all box builders in layout.ts)
  return [
    [lo, c[0][1], c[0][2]],
    [hi, c[1][1], c[1][2]],
    [hi, c[2][1], c[2][2]],
    [lo, c[3][1], c[3][2]],
  ];
}

/**
 * Measure one v3 photo of one piece (photo.piece): fit the camera from the clicks, project the boxes of that
 * piece, read them. Readings carry the plate's global unit, pin and group numbers.
 */
export function measureV3(
  plan: PlateV3Plan,
  photo: V3Photo,
  opts: {
    /**
     * 'pinhole' (default): square pixels, principal point at the image centre; steadier with few clicks.
     * 'dlt': the free 11-parameter camera, for cropped photos.
     */
    camera?: 'pinhole' | 'dlt';
    /**
     * 'pair' (default): raw readings, the pins are the references. 'paper': readings are divided by the paper beside
     * the piece (photo.paper, required) and scaled so the anchor reads its predicted value (see paper.ts).
     */
    reference?: 'pair' | 'paper';
    anchor?: PaperAnchor;
  } = {},
): MeasuredV3 {
  const camera = fitCamera(
    photo.clicks,
    opts.camera === 'dlt'
      ? undefined
      : {
          principal: { x: photo.image.width / 2, y: photo.image.height / 2 },
        },
  );
  const features: (FeatureBox & { id: string })[] = layoutBoxes(
    plan,
    photo.id,
    camera,
    photo.piece,
  );
  const place = placementSigma(photo, camera, features, opts.camera);
  const readings: RawReading[] = features.map((f) => {
    const quad = projectQuad(camera, f.corners3d);
    const px = quadPixels(photo.image, quad, true);
    const s = statOf(px, f.stat, photo.raw);
    const r: RawReading = {
      id: f.id,
      lin: s.lin,
      n: s.n,
      clipFrac: s.clipFrac,
      crushFrac: s.crushFrac,
      spread: s.spread,
      glare: glareStats(px, quad, photo.raw),
    };
    const ps = place.get(f.id);
    if (ps && s.n) {
      const lum = (q: { x: number; y: number }[]) => {
        const st = statOf(quadPixels(photo.image, q), f.stat, photo.raw);
        return (st.lin[0] + st.lin[1] + st.lin[2]) / 3;
      };
      const sh = (dx: number, dy: number) =>
        quad.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      const d = GEOM_STEP;
      const gx = (lum(sh(d, 0)) - lum(sh(-d, 0))) / (2 * d);
      const gy = (lum(sh(0, d)) - lum(sh(0, -d))) / (2 * d);
      const l0 = (s.lin[0] + s.lin[1] + s.lin[2]) / 3;
      r.geom = Math.hypot(gx * ps.x, gy * ps.y) / Math.max(1e-6, l0);
    }
    // pins: the central 50% of the face width (the light field is fitted on these, away from the neighbours)
    if (f.feature.startsWith('pin')) {
      const c = centralQuad(plan, f);
      const cs = statOf(
        quadPixels(photo.image, projectQuad(camera, c)),
        f.stat,
        photo.raw,
      );
      r.central = { lin: cs.lin, n: cs.n, clipFrac: cs.clipFrac };
    }
    return r;
  });
  const issues = qualityV3(plan, photo, camera, features, readings);
  const measured: MeasuredV3 = {
    piece: photo.piece,
    camera,
    readings,
    features,
    issues,
    raw: photo.raw,
  };
  if (opts.reference !== 'paper') return measured;
  if (!photo.paper)
    throw new Error(
      'Mark the white paper beside the piece: these filaments have no usable black and white reference.',
    );
  return paperNormalise(
    measured,
    readPaperStrip(photo.image, photo.paper, camera),
    opts.anchor,
  );
}

/**
 * Per-unit vertical light ratio from the white pins: the pin wall's reading at the wall's height (pinMid) over its
 * reading at the lower patches' height (pinLow), averaged over the white pins adjacent to the unit, per channel
 * (the role of the banded plate's verticalCorrection). Multiply a reading taken at the lower patches' height by
 * this to bring it to the wall's height.
 */
export function verticalRatio(
  plan: PlateV3Plan,
  readings: RawReading[],
  unit: number,
): [number, number, number] | undefined {
  const get = (kind: string, k: number) =>
    readings.find((r) => r.id === `F:${kind}:${k}`);
  const { left, right } = adjacentPins(plan, unit);
  const out: number[][] = [];
  for (const k of [left, right]) {
    if (pinPlace(plan, k).colour !== 'W') continue;
    const m = get('pinMid', k),
      l = get('pinLow', k);
    if (m && l && m.n && l.n && l.lin.every((v) => v > 0))
      out.push(m.lin.map((v, c) => v / l.lin[c]));
  }
  if (!out.length) return undefined;
  return [0, 1, 2].map(
    (c) => out.reduce((s, r) => s + r[c], 0) / out.length,
  ) as [number, number, number];
}

export interface PinReference {
  reading: RawReading;
  /** Reading ids the value was made from, nearest to the unit first. */
  ids: string[];
  /** True when the unit lies outside the pins used (end of the piece): the value is extrapolated. */
  extrapolated: boolean;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * The reference of a unit patch of colour K or W: the reading of the pins of that colour on the unit's piece
 * (feature = the pin feature of the patch's height and orientation, see layout.PIN_OF), interpolated linearly in x
 * to the unit's middle from the nearest pins on either side (same-colour pins stand two positions apart in the
 * 'alternate' layout, so this follows a horizontal light gradient); at a piece end, extrapolated from the two
 * nearest on one side. `usable` filters pin readings (clipped, crushed ...).
 */
export function pinReference(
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

/**
 * Horizontal light gradient across a piece from the same-colour pins: the least-squares slope of the luminance of
 * the pins' readings of one feature (e.g. F:pinMid for the white pins) against x, as a fraction of the mean per
 * 10 mm. Undefined with fewer than three usable pins.
 */
export function pinGradient(
  plan: PlateV3Plan,
  read: (id: string) => RawReading | undefined,
  photo: PhotoId,
  feature: FeatureKind,
  colour: PinColour,
  piece: number,
): number | undefined {
  const pts = piecePins(plan, piece)
    .map((k) => {
      const p = pinPlace(plan, k);
      const r = read(`${photo}:${feature}:${k}`);
      return { x: p.x0 + p.w / 2, c: p.colour, r };
    })
    .filter((p) => p.c === colour && p.r && p.r.n > 0)
    .map((p) => ({ x: p.x, y: (p.r!.lin[0] + p.r!.lin[1] + p.r!.lin[2]) / 3 }));
  if (pts.length < 3) return undefined;
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let sxy = 0,
    sxx = 0;
  for (const p of pts) {
    sxy += (p.x - mx) * (p.y - my);
    sxx += (p.x - mx) ** 2;
  }
  return my > 0 && sxx > 0 ? ((sxy / sxx) * 10) / my : undefined;
}

/** Thrown by measureV3Guarded when G1, G2 or G3 fail: the photo is not measured. */
export class RegistrationRefused extends Error {
  readonly report: RegistrationReport;
  constructor(report: RegistrationReport) {
    super(
      `The photo's registration was not accepted: ${report.reasons.join('; ')}.`,
    );
    this.report = report;
  }
}

/**
 * measureV3 behind the registration guards G1 to G3 (set N Amendment 5): the camera is fitted (weighted by the click
 * sigmas) and tested first, and the photo is not measured, RegistrationRefused is thrown, unless it is accepted. The
 * held-out `photo.checks` are required (G2). Use this for every photo whose readings are scored; measureV3 alone
 * keeps the unguarded behaviour for synthetic and diagnostic callers.
 */
export function measureV3Guarded(
  plan: PlateV3Plan,
  photo: V3Photo,
  opts: Parameters<typeof measureV3>[2] = {},
): MeasuredV3 & { registration: RegistrationReport } {
  const camera = fitCamera(
    photo.clicks,
    opts.camera === 'dlt'
      ? undefined
      : { principal: { x: photo.image.width / 2, y: photo.image.height / 2 } },
  );
  const registration = checkRegistration(plan, {
    view: photo.id === 'T' ? 'T' : 'F',
    piece: photo.piece,
    clicks: photo.clicks,
    checks: photo.checks ?? [],
    camera,
  });
  if (!registration.accepted) throw new RegistrationRefused(registration);
  return { ...measureV3(plan, photo, opts), registration };
}
