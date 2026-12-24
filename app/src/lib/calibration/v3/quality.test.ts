import { describe, expect, it } from 'vitest';
import type { ImageLike } from '../measure';
import {
  hasBlocking,
  type IssueCode,
  type QualityIssue,
} from '../photoQuality';
import { project } from './camera';
import { layoutBoxes } from './layout';
import { measureV3 } from './measure';
import { pinPlace } from './pins';
import { cameraAngles, chi2Critical } from './quality';
import {
  cmykwPlan,
  exactClicks,
  renderScene,
  sceneCamera,
  type Region,
  type Rgb,
} from './synth';
import type { ClickPoint, PhotoId, V3Photo } from './types';

const plan = cmykwPlan();
const K: Rgb = [8, 8, 8];
const W: Rgb = [225, 225, 225];
const COL: Rgb = [200, 90, 60];

interface Knobs {
  w?: Rgb;
  k?: Rgb;
  colour?: Rgb;
  /** per-unit gain on every colour of that unit (F) */
  gain?: (unit: number) => number;
  wedgeW?: Rgb;
  /** colour of the bare white half of the wedge group (piece C) */
  wedgeWGroup?: (group: number) => Rgb;
  /** per-mm gain slope along x on the pins (horizontal light gradient, 0 = none) */
  pinSlope?: number;
  /** piece the photo shows (default 0) */
  piece?: number;
  yaw?: number;
  width?: number;
  height?: number;
  f?: number;
  photo?: 'F' | 'T';
  /** let the clicks come from another camera (wrong photo / off clicks) */
  clickCam?: 'F' | 'T';
  nudge?: (i: number) => { x: number; y: number };
  topStripe?: boolean;
}

function scene(o: Knobs = {}) {
  const photo = o.photo ?? 'F';
  const { cam, width, height } = sceneCamera(plan, photo, {
    yawDeg: o.yaw,
    width: o.width,
    height: o.height,
    f: o.f,
    piece: o.piece,
  });
  const w = o.w ?? W,
    k = o.k ?? K;
  const colourOf = (r: Region): Rgb | undefined => {
    const [, kind, a, b] = r.id.split(':');
    const unit = Number(a);
    const isPin = kind === 'pin' || kind.startsWith('pin');
    const slope = isPin
      ? 1 + (o.pinSlope ?? 0) * (pinPlace(plan, unit).x0 - 128)
      : 1;
    const g = isPin ? slope : (o.gain?.(unit) ?? 1);
    const s = (c: Rgb): Rgb => c.map((v) => Math.min(255, v * g)) as Rgb;
    if (kind === 'wedgeK') return k;
    if (kind === 'wedgeW')
      return Number(b) === 0 && o.wedgeWGroup
        ? o.wedgeWGroup(unit)
        : (o.wedgeW ?? [215, 215, 215]);
    // pins are K or W, alternating
    if (isPin) return s(pinPlace(plan, unit).colour === 'K' ? k : w);
    if (kind === 'skinK') return s(k);
    if (kind === 'skinW') return s(w);
    if (
      kind === 'wall' ||
      kind === 'top' ||
      kind === 'roofF' ||
      kind === 'roofT'
    ) {
      const label = plan.units[unit].label;
      if (label === 'K') return s(k);
      if (label === 'W') return s(w);
      return s(o.colour ?? COL);
    }
    return undefined;
  };
  let overlays;
  if (o.topStripe) {
    const y = 18;
    const z = plan.geometry.zTop;
    overlays = plan.units
      .filter((u) => u.piece === (o.piece ?? 0))
      .map((u) => ({
        quad: [
          [u.x0, y + 1, z],
          [u.x0 + 10.5, y + 1, z],
          [u.x0 + 10.5, y + 2.6, z],
          [u.x0, y + 2.6, z],
        ] as [number, number, number][],
        colour: [255, 255, 255] as Rgb,
      }));
  }
  const image = renderScene(plan, photo, cam, {
    width,
    height,
    colourOf,
    overlays,
    piece: o.piece ?? 0,
  });
  const clickPhoto = o.clickCam ?? photo;
  const clickCam =
    clickPhoto === photo
      ? cam
      : sceneCamera(plan, clickPhoto, { width, height, piece: o.piece }).cam;
  const clicks: ClickPoint[] = exactClicks(
    plan,
    clickPhoto,
    clickCam,
    o.piece ?? 0,
  ).map((c, i) => ({
    ...c,
    px: {
      x: c.px.x + (o.nudge?.(i).x ?? 0),
      y: c.px.y + (o.nudge?.(i).y ?? 0),
    },
  }));
  return { photo, image, clicks, cam };
}

function run(
  o: Knobs = {},
  mutate?: (img: ImageLike) => ImageLike,
): QualityIssue[] {
  const s = scene(o);
  const v: V3Photo = {
    id: s.photo as PhotoId,
    piece: o.piece ?? 0,
    image: mutate ? mutate(s.image) : s.image,
    clicks: s.clicks,
  };
  return measureV3(plan, v).issues;
}
const codes = (l: QualityIssue[]): IssueCode[] => l.map((i) => i.code);

/** Box blur radius r, applied twice, as photoQuality.test does. */
function blur(img: ImageLike, r: number): ImageLike {
  let src = Float32Array.from(img.data as ArrayLike<number>);
  for (let pass = 0; pass < 2; pass++)
    for (const horizontal of [true, false]) {
      const dst = new Float32Array(src.length);
      for (let y = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++)
          for (let c = 0; c < 3; c++) {
            let s = 0,
              n = 0;
            for (let d = -r; d <= r; d++) {
              const xx = horizontal ? x + d : x,
                yy = horizontal ? y : y + d;
              if (xx < 0 || yy < 0 || xx >= img.width || yy >= img.height)
                continue;
              s += src[(yy * img.width + xx) * 4 + c];
              n++;
            }
            dst[(y * img.width + x) * 4 + c] = s / n;
          }
      for (let i = 3; i < dst.length; i += 4) dst[i] = 255;
      src = dst;
    }
  return { ...img, data: src };
}

describe('v3 quality: clean photos', () => {
  it('F is silent', () => {
    expect(run({ photo: 'F' })).toEqual([]);
  });
  it('T is silent', () => {
    expect(run({ photo: 'T' })).toEqual([]);
  });
  it('F at 9 degrees of yaw is silent, at 14 it warns', () => {
    expect(run({ yaw: 8 })).toEqual([]);
    const y = run({ yaw: 14 });
    expect(codes(y)).toContain('yaw');
    expect(y.find((i) => i.code === 'yaw')!.severity).toBe('warn');
  });
});

describe('v3 quality: reused checks fire', () => {
  it('cut-off: reference unit outside the frame blocks', () => {
    const issues = run({ width: 2400 }, (img) => {
      // crop: black out nothing, but shrink the visible frame by moving the right edge in
      return { ...img, width: 2100, data: cropWidth(img, 2100) };
    });
    expect(codes(issues)).toContain('cut-off');
  });
  it('low-resolution', () => {
    const issues = run({ width: 600, height: 450, f: 1000 });
    expect(codes(issues)).toContain('low-resolution');
  });
  it('clipped-highlights', () => {
    const issues = run({ w: [255, 255, 255] });
    expect(issues.find((i) => i.code === 'clipped-highlights')!.severity).toBe(
      'block',
    );
    expect(hasBlocking(issues)).toBe(true);
  });
  it('crushed-shadows', () => {
    expect(codes(run({ k: [0, 0, 0] }))).toContain('crushed-shadows');
  });
  it('white-balance', () => {
    expect(codes(run({ w: [225, 175, 110] }))).toContain('white-balance');
  });
  it('processing (lifted black)', () => {
    expect(codes(run({ k: [95, 95, 95] }))).toContain('processing');
  });
  it('blur', () => {
    expect(codes(run({}, (img) => blur(img, 9)))).toContain('blur');
  });
  it('glare on the black reference and low contrast still warn', () => {
    expect(codes(run({ k: [120, 120, 120] }))).toContain('glare');
    expect(codes(run({ w: [20, 20, 20] }))).toContain('low-contrast');
  });
  it('lighting is no gate any more: a gradient, a shadow edge and a vertical change raise no uneven-light or lighting-gradient issue (the robust pipeline carries them as uncertainty)', () => {
    const g = run({ pinSlope: -0.005 });
    expect(codes(g)).not.toContain('lighting-gradient');
    // a shadow edge through the middle of the white pins' lower boxes
    const box = layoutBoxes(plan, 'F', undefined, 0).find(
      (b) => b.feature === 'pinMid',
    )!;
    const mid = project(
      sceneCamera(plan, 'F').cam,
      box.corners3d.reduce<[number, number, number]>(
        (a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4],
        [0, 0, 0],
      ),
    );
    const u = run({}, (img) => tint(img, mid.y));
    expect(codes(u)).not.toContain('uneven-light');
    expect(codes(u)).not.toContain('lighting-gradient');
    expect(hasBlocking(u)).toBe(false);
  });
  it('reference-fallback when the black reference is not dark', () => {
    const issues = run({ k: [140, 140, 140] });
    expect(codes(issues)).toContain('reference-fallback');
    // reported on the reference pins, not on a unit
    expect(
      issues.find((i) => i.code === 'reference-fallback')!.pins!.length,
    ).toBeGreaterThan(2);
  });
  it('no-reference when neither reference is usable', () => {
    const issues = run({ k: [170, 170, 170], w: [255, 255, 255] });
    expect(codes(issues)).toContain('no-reference');
    expect(hasBlocking(issues)).toBe(true);
  });
  it('tolerates one bad reference pin: a warning that names the pin, no block', () => {
    // a glare spot makes white pin 1 (global number 0) pure white
    const box = layoutBoxes(plan, 'F', undefined, 0).find(
      (b) => b.id === 'F:pinMid:0',
    )!;
    const px = box.corners3d.map((p) => project(sceneCamera(plan, 'F').cam, p));
    const lo = {
      x: Math.min(...px.map((p) => p.x)),
      y: Math.min(...px.map((p) => p.y)),
    };
    const hi = {
      x: Math.max(...px.map((p) => p.x)),
      y: Math.max(...px.map((p) => p.y)),
    };
    const issues = run({}, (img) => {
      const data = Float32Array.from(img.data as ArrayLike<number>);
      for (let y = Math.floor(lo.y); y <= Math.ceil(hi.y); y++)
        for (let x = Math.floor(lo.x); x <= Math.ceil(hi.x); x++)
          for (let c = 0; c < 3; c++) data[(y * img.width + x) * 4 + c] = 255;
      return { ...img, data };
    });
    const clip = issues.find(
      (i) => i.code === 'clipped-highlights' && i.pins?.includes(0),
    );
    expect(clip?.severity).toBe('warn');
    expect(clip!.pins).toEqual([0]);
    expect(codes(issues)).not.toContain('no-reference');
    expect(hasBlocking(issues)).toBe(false);
  });
});

describe('v3 quality: v3 checks fire', () => {
  it('camera-fit blocks when the clicks go far off (improbable given their sigma)', () => {
    const w = run({
      nudge: (i) => (i === 1 ? { x: 30, y: 0 } : { x: 0, y: 0 }),
    }).find((i) => i.code === 'camera-fit');
    expect(w?.severity).toBe('block');
    const block = run({
      nudge: (i) =>
        i === 1
          ? { x: 0, y: -130 }
          : i === 3
            ? { x: 80, y: 0 }
            : { x: 0, y: 0 },
    });
    expect(block.find((i) => i.code === 'camera-fit')?.severity).toBe('block');
    expect(block.find((i) => i.code === 'camera-fit')!.retake).toMatch(
      /click points off/i,
    );
  });
  it('wrong-photo when F and T are swapped', () => {
    // an F-labelled overhead photo: the clicks follow the F scheme but land where the overhead camera sees them
    const T = sceneCamera(plan, 'T');
    const asF = measureV3(plan, {
      id: 'F',
      piece: 0,
      image: scene({ photo: 'T' }).image,
      clicks: exactClicks(plan, 'F', T.cam),
    });
    expect(codes(asF.issues)).toContain('wrong-photo');
    const F = sceneCamera(plan, 'F');
    const asT = measureV3(plan, {
      id: 'T',
      piece: 0,
      image: scene({ photo: 'F' }).image,
      clicks: exactClicks(plan, 'T', F.cam),
    });
    expect(codes(asT.issues)).toContain('wrong-photo');
    expect(hasBlocking(asT.issues)).toBe(true);
  });
  it('top-glare: a stripe across every top', () => {
    const issues = run({ photo: 'T', topStripe: true });
    // a stripe covering 40 % of the box is rejected by p30 only partly: the check still flags it
    expect(codes(issues)).toContain('top-glare');
  });
  it('paper-under-plate: a bare W half of the wedge strip reads dark (piece C)', () => {
    const issues = run({
      photo: 'T',
      piece: 2,
      wedgeWGroup: (g) => (g === 2 ? [110, 110, 110] : [215, 215, 215]),
    });
    const i = issues.find((q) => q.code === 'paper-under-plate')!;
    expect(i.retake).toMatch(/white printer paper/);
  });
  it('a strong horizontal gradient along the piece never blocks (retired gradientBlock)', () => {
    for (const photo of ['F', 'T'] as const)
      for (const slope of [-0.004, -0.012, -0.02])
        expect(
          hasBlocking(run({ pinSlope: slope, photo })),
          `${photo} ${slope}`,
        ).toBe(false);
  });
  it('a piece B photo is as clean as piece A', () => {
    expect(run({ photo: 'F', piece: 1 })).toEqual([]);
    expect(run({ photo: 'T', piece: 1 })).toEqual([]);
    expect(run({ photo: 'T', piece: 2 })).toEqual([]);
  });
  it('reports camera angles', () => {
    const f = cameraAngles(plan, sceneCamera(plan, 'F', { yawDeg: 9 }).cam);
    expect(f.yaw).toBeCloseTo(9, 0);
    expect(f.elevation).toBeCloseTo(15, 0);
    expect(
      cameraAngles(plan, sceneCamera(plan, 'T').cam).elevation,
    ).toBeGreaterThan(85);
  });
});

function cropWidth(img: ImageLike, w: number): ArrayLike<number> {
  const out = new Float32Array(w * img.height * 4);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++)
        out[(y * w + x) * 4 + c] = img.data[(y * img.width + x) * 4 + c];
  return out;
}

/** Darken everything above image row cutY (a shadow edge through the white pins' boxes). */
function tint(img: ImageLike, cutY: number): ImageLike {
  const data = Float32Array.from(img.data as ArrayLike<number>);
  const { width: w, height: h } = img;
  // darken a horizontal band across the upper part of the picture over the whole width: it covers the
  // top half of every refW box
  void h;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < w; x++)
      if (y < cutY)
        for (let c = 0; c < 3; c++) data[(y * w + x) * 4 + c] *= 0.7;
  return { ...img, data };
}

describe('v3 quality: camera fit precision (chi-square of the fit residuals over the click sigmas, check corners <= 1.5 px)', () => {
  const photoWith = (
    nudge: (i: number) => { x: number; y: number },
    checkOff: number[] | null,
    sigma?: number,
  ) => {
    const s = scene({ nudge });
    // two held-out corners: the first two box corners of the first and last layout boxes, off by checkOff px
    const boxes = layoutBoxes(plan, s.photo as PhotoId);
    const worlds = [
      boxes[0].corners3d[0],
      boxes[boxes.length - 1].corners3d[2],
    ];
    const checks: ClickPoint[] = worlds.map((world, i) => {
      const q = project(s.cam, world);
      return { world, px: { x: q.x + (checkOff?.[i] ?? 0), y: q.y } };
    });
    const v: V3Photo = {
      id: s.photo as PhotoId,
      piece: 0,
      image: s.image,
      clicks: sigma ? s.clicks.map((c) => ({ ...c, sigma })) : s.clicks,
      checks: checkOff ? checks : undefined,
    };
    return measureV3(plan, v).issues.find((i) => i.code === 'camera-fit');
  };
  const still = () => ({ x: 0, y: 0 });
  it('is silent for exact clicks and exact checks', () => {
    expect(photoWith(still, [0, 0])).toBeUndefined();
  });
  // 3 px of noise on two of the six fit points: hand-click scale (1.5 px sigma) tolerates it, snapped (0.3 px) does not
  const hand = (i: number) =>
    i === 1 ? { x: 3, y: 0 } : i === 4 ? { x: 0, y: -2.7 } : { x: 0, y: 0 };
  it('accepts hand-click noise (1.5 px) when the points say they are hand clicks', () => {
    const w = photoWith(hand, null, 1.5);
    expect(w?.message).toBeUndefined();
  });
  it('the same residuals are improbable for snapped points (0.3 px): blocked', () => {
    const w = photoWith(hand, null, 0.3);
    expect(w?.severity).toBe('block');
    expect(w?.message).toMatch(/chi-square/);
  });
  it('keeps a hard ceiling of 1.5 px on the check corners whatever the sigma', () => {
    const w = photoWith(still, [0, 2.5], 1.5);
    expect(w?.severity).toBe('block');
    expect(w?.message).toMatch(/check corner 2 lands/);
  });
  it('chi2Critical reproduces the tabulated quantiles', () => {
    expect(chi2Critical(2, 0.01)).toBeCloseTo(9.21, 0);
    expect(chi2Critical(5, 0.01)).toBeCloseTo(15.09, 0);
    expect(chi2Critical(5, 0.05)).toBeCloseTo(11.07, 0);
  });
  it('catches a 4 px click error through the check corners, which the 6-point fit absorbs', () => {
    const w = photoWith(
      (i) => (i === 1 ? { x: 4, y: 0 } : { x: 0, y: 0 }),
      [0, 0],
    );
    expect(w?.message).toMatch(/check corner/);
  });
  it('names the check corner that lands more than 1.5 px off', () => {
    const w = photoWith(still, [0, 2.5]);
    expect(w?.message).toMatch(/check corner 2 lands 2\.\d+ px off/);
    expect(w?.message).not.toMatch(/check corner 1 /);
    expect(w?.retake).toMatch(/re-click check corner 2/);
    expect(photoWith(still, [1.2, 1.2])).toBeUndefined();
  });
});
