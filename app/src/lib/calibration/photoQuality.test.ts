import { describe, expect, it } from 'vitest';
import { bandMarkerZ } from '../strip';
import { planCalibration } from './print';
import { STRIP } from '../strip';
import {
  QUALITY,
  edgeWidth,
  hasBlocking,
  photoQuality,
  visibleFraction,
  type IssueCode,
  type QualityIssue,
} from './photoQuality';
import { bandBoxes, type ImageLike, type PhotoShot } from './measure';

// ---- synthetic banded plate -------------------------------------------------------------------------
type V3 = [number, number, number];
interface Opts {
  /** nub spacing in px */
  spacing?: number;
  /** x of the first nub centre */
  x0?: number;
  width?: number;
  nubs?: number;
  bg?: V3;
  k?: V3;
  w?: V3;
  colour?: V3;
  /** per-nub multiplier on every channel, in sRGB levels (lighting gradient) */
  gain?: (i: number) => number;
  /** per-nub colour band */
  colourAt?: (i: number) => V3 | undefined;
  /** per-nub override of one band's value */
  kAt?: (i: number) => V3 | undefined;
  /** white band top / bottom halves for nub i (uneven light) */
  wHalves?: (i: number) => [V3, V3] | undefined;
}
const MZ = 14;
const rowY = 250;

function plate(o: Opts = {}) {
  const spacing = o.spacing ?? 150;
  const n = o.nubs ?? 8;
  const x0 = o.x0 ?? 120;
  const width = o.width ?? Math.round(x0 + spacing * (n - 1) + 120);
  const height = 500;
  const data = new Uint8ClampedArray(width * height * 4);
  const bg = o.bg ?? [215, 215, 215];
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = 255;
  }
  const paint = (x0_: number, x1: number, y0: number, y1: number, c: V3) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(height, y1); y++)
      for (let x = Math.max(0, Math.round(x0_)); x < Math.min(width, x1); x++) {
        const i = (y * width + x) * 4;
        data[i] = c[0];
        data[i + 1] = c[1];
        data[i + 2] = c[2];
      }
  };
  const pxMm = spacing / STRIP.pitch;
  const dia = STRIP.nubDiameter * pxMm;
  const centers = Array.from({ length: n }, (_, i) => ({
    x: x0 + i * spacing,
    y: rowY,
  }));
  const k0 = o.k ?? [6, 6, 6],
    w0 = o.w ?? [225, 225, 225],
    c0 = o.colour ?? [200, 90, 60];
  centers.forEach((p, i) => {
    const g = o.gain?.(i) ?? 1;
    const s = (c: V3): V3 => c.map((v) => Math.min(255, v * g)) as V3;
    const band = (z0: number, z1: number, c: V3) =>
      paint(
        p.x - dia / 2,
        p.x + dia / 2,
        p.y - (z1 - MZ) * pxMm,
        p.y - (z0 - MZ) * pxMm,
        c,
      );
    band(0, 3, s(o.kAt?.(i) ?? k0));
    const halves = o.wHalves?.(i);
    if (halves) {
      band(3, 6.5, s(halves[1]));
      band(6.5, 10, s(halves[0]));
    } else band(3, 10, s(w0));
    // reference nubs are solid black / white all the way up
    band(10, 18, s(o.colourAt?.(i) ?? (i === 0 ? k0 : i === n - 1 ? w0 : c0)));
  });
  const image: ImageLike = { width, height, data };
  const shot: PhotoShot = {
    image,
    kind: 'wall',
    markerZ: MZ,
    rows: [
      {
        nubIndices: centers.map((_, i) => i),
        centers,
        refs: { black: 0, white: n - 1 },
      },
    ],
  };
  return shot;
}
const codes = (l: QualityIssue[]) => l.map((i) => i.code);
const find = (l: QualityIssue[], c: IssueCode) => l.find((i) => i.code === c);

/** Box blur, horizontal and vertical, radius r (applied twice: close to a Gaussian). */
function blur(img: ImageLike, r: number): ImageLike {
  let src = img.data;
  for (let pass = 0; pass < 2; pass++) {
    for (const horizontal of [true, false]) {
      const dst = new Uint8ClampedArray(src.length);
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
  }
  return { ...img, data: src };
}

describe('photoQuality, banded plate', () => {
  it('passes a clean photo', () => {
    expect(photoQuality(plate())).toEqual([]);
  });

  it('returns nothing before the rows are marked', () => {
    const shot = plate();
    shot.rows[0].centers = [];
    expect(photoQuality(shot)).toEqual([]);
  });

  it('blocks clipped white bands and names the retake', () => {
    const issues = photoQuality(plate({ w: [255, 255, 255] }));
    const i = find(issues, 'clipped-highlights')!;
    expect(i.severity).toBe('block');
    expect(i.nubs).toContain(7);
    expect(i.retake).toMatch(/dimmer light|exposure/);
    expect(hasBlocking(issues)).toBe(true);
  });

  it('warns about a colour channel at 255 on a coloured nub', () => {
    const shot = plate({
      colour: [200, 90, 60],
      gain: (i) => (i === 3 ? 1.28 : 1),
    });
    const issues = photoQuality(shot);
    const i = find(issues, 'clipped-highlights')!;
    expect(i.severity).toBe('warn');
    expect(i.nubs).toEqual([3]);
  });

  it('warns about crushed black bands (reading 0)', () => {
    const issues = photoQuality(plate({ k: [0, 0, 0] }));
    const i = find(issues, 'crushed-shadows')!;
    expect(i.severity).toBe('warn');
    expect(i.retake).toMatch(/more light|exposure/);
    expect(photoQuality(plate({ k: [6, 6, 6] }))).toEqual([]);
  });

  it('flags a strongly tinted white reference, not a mildly warm one', () => {
    const blue = find(
      photoQuality(plate({ w: [120, 170, 235] })),
      'white-balance',
    )!;
    expect(blue.message).toMatch(/blue/);
    expect(blue.value!).toBeGreaterThan(QUALITY.tintWarn);
    expect(
      find(photoQuality(plate({ w: [235, 225, 205] })), 'white-balance'),
    ).toBeUndefined();
    const extreme = find(
      photoQuality(plate({ w: [60, 150, 240] })),
      'white-balance',
    )!;
    expect(extreme.severity).toBe('block');
  });

  it('flags a lifted black band as phone processing', () => {
    const issues = photoQuality(plate({ k: [110, 110, 110] }));
    const i = find(issues, 'processing')!;
    expect(i.message).toMatch(/HDR/);
    expect(i.retake).toMatch(/HDR/);
    expect(i.value!).toBeGreaterThan(QUALITY.blackToWhiteWarn);
  });

  it('detects blur relative to the nub size and not on a sharp photo', () => {
    const sharp = plate();
    expect(find(photoQuality(sharp), 'blur')).toBeUndefined();
    const soft = photoQuality({ ...sharp, image: blur(sharp.image, 6) });
    expect(find(soft, 'blur')).toBeDefined();
    const mush = photoQuality({ ...sharp, image: blur(sharp.image, 18) });
    expect(find(mush, 'blur')!.severity).toBe('block');
    // the same blur on a bigger nub is a smaller fraction of it
    const big = plate({ spacing: 400, x0: 300 });
    expect(
      find(photoQuality({ ...big, image: blur(big.image, 6) }), 'blur'),
    ).toBeUndefined();
  });

  it('blocks when there are too few pixels per nub', () => {
    const tiny = photoQuality(plate({ spacing: 22, x0: 30 }));
    const i = find(tiny, 'low-resolution')!;
    expect(i.severity).toBe('block');
    expect(i.retake).toMatch(/closer|zoom/);
    const small = find(
      photoQuality(plate({ spacing: 52, x0: 40 })),
      'low-resolution',
    );
    expect(small?.severity).toBe('warn');
    expect(
      find(photoQuality(plate({ spacing: 150 })), 'low-resolution'),
    ).toBeUndefined();
  });

  it('names the nubs with glare on the black band, and falls back for them', () => {
    const issues = photoQuality(
      plate({ kAt: (i) => (i === 2 || i === 4 ? [150, 150, 150] : undefined) }),
    );
    const i = find(issues, 'glare')!;
    expect(i.severity).toBe('warn');
    expect(i.nubs).toEqual([2, 4]);
    expect(hasBlocking(issues)).toBe(false);
  });

  it('flags uneven white bands, as a block when most nubs are affected', () => {
    const few = photoQuality(
      plate({
        wHalves: (i) =>
          i === 3
            ? [
                [235, 235, 235],
                [150, 150, 150],
              ]
            : undefined,
      }),
    );
    const f = find(few, 'uneven-light')!;
    expect(f.severity).toBe('warn');
    expect(f.nubs).toEqual([3]);
    const most = photoQuality(
      plate({
        wHalves: () => [
          [235, 235, 235],
          [150, 150, 150],
        ],
      }),
    );
    expect(find(most, 'uneven-light')!.severity).toBe('block');
  });

  it('flags a lighting gradient along the row that the per-nub bands cannot absorb', () => {
    // brightness (linear) falls linearly to the fraction f between the first and last coloured nub
    const grad =
      (f: number) =>
      (i: number) =>
        Math.pow(1 - (1 - f) * Math.min(1, Math.max(0, (i - 1) / 5)), 1 / 2.2);
    const w = find(
      photoQuality(plate({ gain: grad(0.4) })),
      'lighting-gradient',
    )!;
    expect(w.severity).toBe('warn');
    expect(w.nubs.length).toBeGreaterThan(0);
    const block = photoQuality(plate({ gain: grad(0.2) }));
    expect(find(block, 'lighting-gradient')!.severity).toBe('block');
    expect(
      find(photoQuality(plate({ gain: grad(0.8) })), 'lighting-gradient'),
    ).toBeUndefined();
  });

  it('flags strong light change with height on the white nub', () => {
    const shot = plate();
    const px = shot.image.data as Uint8ClampedArray;
    const w = shot.rows[0].centers[7];
    const pxMm = 150 / STRIP.pitch;
    const b = bandBoxes(w, 150, MZ);
    // darken the colour wall of the white nub (the white band stays bright)
    for (
      let y = Math.round(b.colour.cy - b.colour.halfH - 3 * pxMm);
      y < Math.round(b.colour.cy + b.colour.halfH);
      y++
    )
      for (let x = Math.round(w.x - 30); x < w.x + 30; x++) {
        const i = (y * shot.image.width + x) * 4;
        px[i] = px[i + 1] = px[i + 2] = 110;
      }
    const i = find(photoQuality(shot), 'lighting-gradient')!;
    expect(i.nubs).toEqual([7]);
    expect(i.message).toMatch(/height/);
  });
});

describe('photoQuality, frame edges', () => {
  it('blocks a white reference nub that is cut off by the frame, as in the failed check photo', () => {
    // the last nub (the white reference) sticks out of the right edge
    const shot = plate({ width: 120 + 150 * 7 + 30 });
    const issues = photoQuality(shot);
    const i = find(issues, 'cut-off')!;
    expect(i.severity).toBe('block');
    expect(i.nubs).toEqual([7]);
    expect(i.message).toMatch(/reference/);
    expect(i.retake).toMatch(/whole plate/);
    expect(hasBlocking(issues)).toBe(true);
  });

  it('blocks a reference whose sample boxes leave the frame', () => {
    const shot = plate({ width: 120 + 150 * 7 + 40 });
    expect(find(photoQuality(shot), 'cut-off')!.severity).toBe('block');
  });

  it('only warns about a coloured nub that is partly outside', () => {
    // first nub is the black reference; make the second nub the cut one by dropping the first column
    const shot = plate({ x0: 120 });
    shot.rows[0].refs = { black: 0, white: 7 };
    shot.rows[0].centers[1] = { x: 40, y: rowY };
    const issues = photoQuality(shot);
    const i = issues.find((x) => x.code === 'cut-off')!;
    expect(i.severity).toBe('warn');
    expect(i.nubs).toEqual([1]);
  });

  it('ignores a reference the user marked missing', () => {
    const shot = plate({ width: 120 + 150 * 7 + 30 });
    shot.rows[0].refs.missing = { white: true };
    expect(hasBlocking(photoQuality(shot))).toBe(false);
  });

  it('measures how much of a rectangle is inside the image', () => {
    const img = { width: 100, height: 100, data: new Uint8ClampedArray(0) };
    expect(visibleFraction(img, { x0: 10, x1: 30, y0: 10, y1: 30 })).toBe(1);
    expect(
      visibleFraction(img, { x0: 90, x1: 110, y0: 10, y1: 30 }),
    ).toBeCloseTo(0.5);
    expect(visibleFraction(img, { x0: 200, x1: 210, y0: 0, y1: 10 })).toBe(0);
  });
});

describe('photoQuality, references', () => {
  it('blocks when no reference is usable and no paper is marked', () => {
    const shot = plate();
    shot.rows[0].refs.missing = { black: true, white: true };
    const i = find(photoQuality(shot), 'no-reference')!;
    expect(i.severity).toBe('block');
    shot.paper = { x: 60, y: 450 };
    expect(find(photoQuality(shot), 'no-reference')).toBeUndefined();
    expect(find(photoQuality(shot), 'reference-fallback')!.severity).toBe(
      'warn',
    );
  });

  it('does not call a row with a single reference by design a fallback', () => {
    const shot = plate();
    shot.rows[0].refs = { white: 7 };
    expect(codes(photoQuality(shot))).not.toContain('reference-fallback');
  });
});

describe('photoQuality, old plate (one box per nub)', () => {
  const old = (o: Opts = {}): PhotoShot => {
    // reference nubs are solid black / white; the click is the middle of the colour band
    const s = plate({
      ...o,
      colourAt: (i) =>
        i === 0
          ? (o.k ?? [6, 6, 6])
          : i === 7
            ? (o.w ?? [225, 225, 225])
            : undefined,
    });
    delete s.markerZ;
    return s;
  };
  it('passes a clean plate and flags a cut-off white reference', () => {
    expect(photoQuality(old())).toEqual([]);
    const cut = old({ width: 120 + 150 * 7 + 30 });
    expect(find(photoQuality(cut), 'cut-off')!.severity).toBe('block');
  });
  it('flags a clipped white reference and a bright black reference', () => {
    const clip = photoQuality(old({ w: [255, 255, 255] }));
    expect(find(clip, 'clipped-highlights')).toBeDefined();
    const s = old();
    const g = photoQuality({
      ...s,
      image: (() => {
        const px = new Uint8ClampedArray(s.image.data);
        const p = s.rows[0].centers[0];
        for (let y = p.y - 40; y < p.y + 40; y++)
          for (let x = p.x - 40; x < p.x + 40; x++) {
            const i = (Math.round(y) * s.image.width + Math.round(x)) * 4;
            px[i] = px[i + 1] = px[i + 2] = 120;
          }
        return { ...s.image, data: px };
      })(),
    });
    expect(codes(g)).toContain('processing');
  });
});

describe('edgeWidth', () => {
  it('is about 2 px for a sharp step and grows with blur', () => {
    const w = 80,
      h = 40;
    const img = (r: number): ImageLike => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = i % w < 40 ? 40 : 220;
        data[i * 4 + 3] = 255;
      }
      return r
        ? blur({ width: w, height: h, data }, r)
        : { width: w, height: h, data };
    };
    const rect = { x0: 5, x1: 75, y0: 5, y1: 35 };
    const sharp = edgeWidth(img(0), rect)!;
    expect(sharp).toBeGreaterThan(1.5);
    expect(sharp).toBeLessThan(3);
    expect(edgeWidth(img(4), rect)!).toBeGreaterThan(sharp * 3);
  });
  it('gives up on a flat area', () => {
    const data = new Uint8ClampedArray(40 * 40 * 4).fill(100);
    expect(
      edgeWidth(
        { width: 40, height: 40, data },
        { x0: 2, x1: 38, y0: 2, y1: 38 },
      ),
    ).toBeUndefined();
  });
});

describe('plan integration', () => {
  it('uses the same marker height as the real banded plate', () => {
    const plan = planCalibration(undefined, { bands: true });
    expect(plan.bands).toBeDefined();
    expect(bandMarkerZ(plan)).toBeCloseTo(MZ, 5);
  });
});
