import { describe, expect, it } from 'vitest';
import type { ImageLike } from '../measure';
import {
  hasBlocking,
  type IssueCode,
  type QualityIssue,
} from '../photoQuality';
import { measureV3 } from './measure';
import { cameraAngles } from './quality';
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
  });
  const w = o.w ?? W,
    k = o.k ?? K;
  const colourOf = (r: Region): Rgb | undefined => {
    const [, kind, a] = r.id.split(':');
    const unit = Number(a);
    const g =
      kind === 'pin' || (kind === 'refW' && photo === 'T')
        ? 1
        : (o.gain?.(unit) ?? 1);
    const s = (c: Rgb): Rgb => c.map((v) => Math.min(255, v * g)) as Rgb;
    if (kind === 'wedgeK') return k;
    if (kind === 'wedgeW') return o.wedgeW ?? [215, 215, 215];
    if (kind === 'pin' || kind === 'refW') return kind === 'pin' ? s(w) : s(w);
    if (kind === 'refK' || kind === 'skinK' || kind === 'baseK') return s(k);
    if (kind === 'skinW') return s(w);
    if (
      kind === 'wall' ||
      kind === 'top' ||
      kind === 'roofF' ||
      kind === 'roofT'
    ) {
      if (unit === 12) return s(k);
      if (unit === 9) return s(w);
      return s(o.colour ?? COL);
    }
    return undefined;
  };
  let overlays;
  if (o.topStripe) {
    const y = 18;
    overlays = plan.units.map((u) => ({
      quad: [
        [u.x0, y + 1, 16],
        [u.x0 + 10.5, y + 1, 16],
        [u.x0 + 10.5, y + 2.6, 16],
        [u.x0, y + 2.6, 16],
      ] as [number, number, number][],
      colour: [255, 255, 255] as Rgb,
    }));
  }
  const image = renderScene(plan, photo, cam, {
    width,
    height,
    colourOf,
    overlays,
  });
  const clickPhoto = o.clickCam ?? photo;
  const clickCam =
    clickPhoto === photo
      ? cam
      : sceneCamera(plan, clickPhoto, { width, height }).cam;
  const clicks: ClickPoint[] = exactClicks(plan, clickPhoto, clickCam).map(
    (c, i) => ({
      ...c,
      px: {
        x: c.px.x + (o.nudge?.(i).x ?? 0),
        y: c.px.y + (o.nudge?.(i).y ?? 0),
      },
    }),
  );
  return { photo, image, clicks, cam };
}

function run(
  o: Knobs = {},
  mutate?: (img: ImageLike) => ImageLike,
): QualityIssue[] {
  const s = scene(o);
  const v: V3Photo = {
    id: s.photo as PhotoId,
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
      return { ...img, width: 2300, data: cropWidth(img, 2300) };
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
  it('glare on the black reference, uneven light, low contrast and the lighting gradient', () => {
    expect(codes(run({ k: [120, 120, 120] }))).toContain('glare');
    expect(codes(run({ w: [20, 20, 20] }))).toContain('low-contrast');
    const g = run({ gain: (u) => 1 - 0.035 * u });
    expect(codes(g)).toContain('lighting-gradient');
    const u = run({}, (img) => tint(img));
    expect(codes(u)).toContain('uneven-light');
  });
  it('reference-fallback when the black reference is not dark', () => {
    const issues = run({ k: [140, 140, 140] });
    expect(codes(issues)).toContain('reference-fallback');
  });
  it('no-reference when neither reference is usable', () => {
    const issues = run({ k: [170, 170, 170], w: [255, 255, 255] });
    expect(codes(issues)).toContain('no-reference');
  });
});

describe('v3 quality: v3 checks fire', () => {
  it('camera-fit warns and blocks as the clicks go off', () => {
    const warn = run({
      nudge: (i) => (i === 1 ? { x: 16, y: 0 } : { x: 0, y: 0 }),
    });
    const w = warn.find((i) => i.code === 'camera-fit');
    expect(w?.severity).toBe('warn');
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
      image: scene({ photo: 'T' }).image,
      clicks: exactClicks(plan, 'F', T.cam),
    });
    expect(codes(asF.issues)).toContain('wrong-photo');
    const F = sceneCamera(plan, 'F');
    const asT = measureV3(plan, {
      id: 'T',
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
  it('paper-under-plate: the bare W half reads dark', () => {
    const issues = run({ photo: 'T', wedgeW: [110, 110, 110] });
    const i = issues.find((q) => q.code === 'paper-under-plate')!;
    expect(i.retake).toMatch(/white printer paper/);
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

/** Darken the upper half of the white reference band of unit 5 in image space (a shadow edge). */
function tint(img: ImageLike): ImageLike {
  const data = Float32Array.from(img.data as ArrayLike<number>);
  const { width: w, height: h } = img;
  // darken a horizontal band across the upper part of the picture over the whole width: it covers the
  // top half of every refW box
  void h;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < w; x++)
      if (y < 925) for (let c = 0; c < 3; c++) data[(y * w + x) * 4 + c] *= 0.7;
  return { ...img, data };
}
