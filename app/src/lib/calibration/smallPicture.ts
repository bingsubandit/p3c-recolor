// The copy of a stored card picture that goes into the setup file (photos.ts keeps the full one): linear sRGB,
// averaged over areas down to 6 px per mm of card, then packed like a RAW picture (pictureCodec.ts: steps of one
// noise sigma with subtractive dither). A photo with fewer px per mm is not resized. Beside it, the share of
// clipped source pixels in each averaged pixel, which averaging would otherwise hide.
//
// A later re-reading of this copy:
// - takes which windows and strips are accepted from the stored verdicts (`ShotFacts.verdicts`, `issues`,
//   `measured`). It does not run the guards on these pixels: they were set for the photo's own.
// - reads standard errors with the noise correlation of the resized pixels: neighbours share more noise than in
//   the photo (guards.ts `PIX_CORR` alone gives about half the true error at a third of the size).
import { deflate, inflate, encodeCut, decodeRegion } from './pictureCodec';
import type { Region } from './pictureCodec';
import { encodedToLinearSrgb, type PhotoColorSpace } from './photoDecode';
import { CLIP_LIN } from './measure';
import type { PictureRecord } from './photos';

export const PICTURE_PX_PER_MM = 6;

/** `x`, `y`: origin in the photo; `width`, `height`: size of the small picture, which covers `from` photo px. */
export interface SmallRegion extends Region {
  from: { width: number; height: number };
  /** share of clipped source pixels, 0..255 per averaged pixel, deflated */
  share: Uint8Array;
}

export interface SmallPictureRecord {
  v: 1;
  small: true;
  /** size of the photo */
  width: number;
  height: number;
  /** of the photo; the pixels here are linear sRGB */
  space: PhotoColorSpace | 'linear';
  card: SmallRegion;
  paper?: SmallRegion;
}

/** For each of `n` output pixels, the source pixels it covers along one axis and their shares. */
function boxWeights(src: number, n: number): [number, number][][] {
  const f = src / n;
  return Array.from({ length: n }, (_, i) => {
    const a = i * f,
      b = (i + 1) * f;
    const out: [number, number][] = [];
    for (let j = Math.floor(a); j < b - 1e-9 && j < src; j++)
      out.push([j, (Math.min(b, j + 1) - Math.max(a, j)) / f]);
    return out;
  });
}

async function shrinkRegion(
  r: Region,
  space: SmallPictureRecord['space'],
  factor: number,
): Promise<SmallRegion> {
  const { rgb, clipped } = await decodeRegion(r);
  const n = r.width * r.height;
  const lin = new Float32Array(n * 3),
    clip = new Uint8Array(n);
  if (space === 'linear') {
    lin.set(rgb);
    for (let i = 0; i < n; i++) clip[i] = clipped![i] ? 1 : 0;
  } else
    for (let i = 0; i < n; i++) {
      const v = encodedToLinearSrgb(
        rgb[i * 3],
        rgb[i * 3 + 1],
        rgb[i * 3 + 2],
        space,
      );
      lin.set(v, i * 3);
      clip[i] = Math.max(...v) >= CLIP_LIN ? 1 : 0;
    }
  const w = Math.max(1, Math.round(r.width / factor)),
    h = Math.max(1, Math.round(r.height / factor));
  const wx = boxWeights(r.width, w),
    wy = boxWeights(r.height, h);
  const mean = new Float32Array(w * h * 3),
    share = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * w + x;
      const sum = [0, 0, 0];
      let c = 0;
      for (const [j, q] of wy[y])
        for (const [i, p] of wx[x]) {
          const s = j * r.width + i,
            z = p * q;
          for (let k = 0; k < 3; k++) sum[k] += z * lin[s * 3 + k];
          c += z * clip[s];
        }
      mean.set(sum, o * 3);
      share[o] = Math.round(255 * Math.min(1, c));
    }
  const { clipped: _, ...packed } = await encodeCut({
    x: r.x,
    y: r.y,
    width: w,
    height: h,
    rgb: mean,
  });
  return {
    ...packed,
    from: { width: r.width, height: r.height },
    share: await deflate(share),
  };
}

/** The small copy of a picture whose card shows `pxPerMm` photo px per mm. */
export async function shrinkPicture(
  p: PictureRecord,
  pxPerMm: number,
): Promise<SmallPictureRecord> {
  const factor = Math.max(1, pxPerMm / PICTURE_PX_PER_MM);
  return {
    v: 1,
    small: true,
    width: p.width,
    height: p.height,
    space: p.space,
    card: await shrinkRegion(p.card, p.space, factor),
    ...(p.paper ? { paper: await shrinkRegion(p.paper, p.space, factor) } : {}),
  };
}

/**
 * A small region on the photo's own pixel grid, by linear interpolation: linear sRGB, `r.from` pixels. A pixel over
 * a mostly clipped source has its brightest channel at the clip level at least; a RAW picture is cut at zero, as its
 * decoder cuts the photo.
 */
export async function smallPixels(
  r: SmallRegion,
  linear: boolean,
): Promise<Float32Array> {
  const { rgb: d } = await decodeRegion(r);
  const share = await inflate(r.share);
  const { width: w, height: h, from } = r;
  const at = (m: number, f: number, size: number) => {
    const t = Math.max(0, Math.min(size - 1, (m + 0.5) / f - 0.5));
    const i = Math.max(0, Math.min(size - 2, Math.floor(t)));
    return [i, t - i, Math.min(size - 1, i + 1)] as const;
  };
  const fx = from.width / w,
    fy = from.height / h;
  const columns = Array.from({ length: from.width }, (_, x) => at(x, fx, w));
  const out = new Float32Array(from.width * from.height * 3);
  for (let y = 0; y < from.height; y++) {
    const [j, v, j1] = at(y, fy, h);
    const cy = Math.min(h - 1, Math.floor((y + 0.5) / fy));
    for (let x = 0; x < from.width; x++) {
      const [i, u, i1] = columns[x];
      const o = (y * from.width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const value =
          (1 - v) *
            ((1 - u) * d[(j * w + i) * 3 + c] + u * d[(j * w + i1) * 3 + c]) +
          v *
            ((1 - u) * d[(j1 * w + i) * 3 + c] + u * d[(j1 * w + i1) * 3 + c]);
        out[o + c] = linear ? Math.max(0, value) : value;
      }
      if (share[cy * w + Math.min(w - 1, Math.floor((x + 0.5) / fx))] > 127) {
        const px = out.subarray(o, o + 3);
        const top =
          px[0] >= px[1] && px[0] >= px[2] ? 0 : px[1] >= px[2] ? 1 : 2;
        px[top] = Math.max(px[top], Math.fround(CLIP_LIN * (1 + 1e-6)));
      }
    }
  }
  return out;
}
