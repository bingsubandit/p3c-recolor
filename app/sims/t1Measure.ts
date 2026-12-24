// Test print T1: from a photo and its registered clicks (the dev page's export) to the window readings that
// `scoreT1` takes (`T1Measured`). Geometry comes from the registered clicks through the camera fit on their known 3D
// points (base corners at z = 1, top-face corners at their own z), the windows from `t1Windows` (the corner list of
// preregistration.md "Measurement"); each window is the mean of the linear RGB of the pixels whose centre lies in its
// projected quad, with a standard error of the mean from the pixel sd over the effective pixel count.
// Effective pixel count: n_eff = n (1 - rho) / (1 + rho), the effective sample size of a first-order autocorrelated
// series (Bartlett), rho the mean lag-1 autocorrelation of the window's pixels along x and along y. A demosaiced or
// re-sampled photo has rho > 0; an uncorrelated one has n_eff = n.
// No value is chosen here: the rule of `scoreT1` is unchanged.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decode as decodeJpeg } from 'jpeg-js';
import { fitCamera, projectQuad } from '../src/lib/calibration/v3/camera';
import type { ClicksFile } from '../src/lib/calibration/v3/clicks';
import { clickSigma, principalOf } from '../src/lib/calibration/v3/clicks';
import { quadPixels } from '../src/lib/calibration/v3/sample';
import type { CameraModel } from '../src/lib/calibration/v3/types';
import type { ImageLike } from '../src/lib/calibration/measure';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { srgbToLinear } from '../src/lib/color';
import { T1_UNITS, cameraTiltDeg, t1Windows } from '../src/lib/devT1';
import type { T1Measured } from './t1Lib';

export type PhotoKind = 'dng' | 'jpeg-display-p3' | 'jpeg-srgb';
export interface LoadedPhoto {
  image: ImageLike;
  /** how the pixels were decoded, recorded with the score */
  source: {
    kind: PhotoKind;
    file: string;
    sha256: string;
    width: number;
    height: number;
    decode: string;
  };
}

// Display P3 and sRGB share the primaries' white (D65) and the sRGB transfer curve: linear P3 to linear sRGB is one
// 3x3 matrix (unclamped: a P3 colour outside sRGB gives a negative component, kept)
const P3_TO_XYZ = [
  [0.4865709, 0.2656677, 0.1982173],
  [0.2289746, 0.6917385, 0.0792869],
  [0.0, 0.0451134, 1.0439444],
];
const XYZ_TO_SRGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
];
// (the rounded constants are normalised row by row so that D65 white maps to exactly (1, 1, 1))
export const P3_TO_SRGB = XYZ_TO_SRGB.map((r) => {
  const row = [0, 1, 2].map((j) =>
    r.reduce((s, v, k) => s + v * P3_TO_XYZ[k][j], 0),
  );
  const sum = row[0] + row[1] + row[2];
  return row.map((v) => v / sum);
});

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** The photo as linear sRGB: a DNG through the app's reader (as bleed_decode.ts), else a Display P3 or sRGB JPEG. */
export async function loadT1Photo(file: string): Promise<LoadedPhoto> {
  const buf = readFileSync(file);
  const digest = sha(buf);
  if (/\.dng$/i.test(file)) {
    const r = await readDngFile(new Blob([new Uint8Array(buf)]), 2400);
    return {
      image: r.image,
      source: {
        kind: 'dng',
        file,
        sha256: digest,
        width: r.image.width,
        height: r.image.height,
        decode:
          'readDngFile maxDim 2400 (linear sRGB, upright by the Orientation tag)',
      },
    };
  }
  const j = decodeJpeg(buf, { useTArray: true, formatAsRGBA: true });
  // the ICC profile name decides the colour space (a profile is in the file as text)
  const text = Buffer.from(buf).toString('latin1');
  const p3 = /Display P3/.test(text);
  if (!p3 && !/sRGB/.test(text) && /ICC_PROFILE/.test(text))
    throw new Error(
      `${file}: an ICC profile that is neither Display P3 nor sRGB`,
    );
  const n = j.width * j.height;
  const f32 = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const l = [0, 1, 2].map((c) => srgbToLinear(j.data[4 * i + c] / 255));
    for (let c = 0; c < 3; c++)
      f32[4 * i + c] = p3
        ? P3_TO_SRGB[c][0] * l[0] +
          P3_TO_SRGB[c][1] * l[1] +
          P3_TO_SRGB[c][2] * l[2]
        : l[c];
    f32[4 * i + 3] = 1;
  }
  return {
    image: {
      width: j.width,
      height: j.height,
      data: j.data,
      linear: true,
      dataF32: f32,
    },
    source: {
      kind: p3 ? 'jpeg-display-p3' : 'jpeg-srgb',
      file,
      sha256: digest,
      width: j.width,
      height: j.height,
      decode: p3
        ? 'JPEG, sRGB transfer curve to linear, Display P3 to linear sRGB (3x3, unclamped)'
        : 'JPEG, sRGB transfer curve to linear',
    },
  };
}

export interface WindowReading {
  id: string;
  n: number;
  nEff: number;
  rho: number;
  mean: number[];
  se: number[];
  /** the quad on the photo, px */
  quad: { x: number; y: number }[];
}
export interface Registration {
  camera: CameraModel;
  fitRmsPx: number;
  checkErrPx: number[];
  tiltDeg: number;
  /** the unit labels the user flagged as shadowed (clicks file `shadowed`); absent = the question was not answered */
  shadowed: string[] | null;
}

/** Fit of the registered clicks: the camera and its tilt. Throws if the clicks are not on this image's grid. */
export function registerT1(
  clicks: ClicksFile,
  photo: LoadedPhoto,
): Registration {
  const { image } = photo;
  if (
    clicks.image.width !== image.width ||
    clicks.image.height !== image.height
  )
    throw new Error(
      `clicks are on a ${clicks.image.width} x ${clicks.image.height} grid, the photo is ${image.width} x ${image.height}`,
    );
  if (clicks.image.sha256 !== photo.source.sha256)
    throw new Error(
      `the clicks were made on another file (${clicks.image.name}, sha256 ${clicks.image.sha256.slice(0, 12)}), not on ${photo.source.file}`,
    );
  const camera = fitCamera(
    clicks.points.map((p) => ({
      world: p.world,
      px: { x: p.px[0], y: p.px[1] },
      sigma: clickSigma(p.status),
    })),
    { principal: principalOf(image.width, image.height) },
  );
  const checkErrPx = clicks.checks.map((c) => {
    const q = projectQuad(camera, [c.world, c.world, c.world, c.world])[0];
    return Math.hypot(q.x - c.px[0], q.y - c.px[1]);
  });
  return {
    camera,
    fitRmsPx: camera.rmsPx,
    checkErrPx,
    tiltDeg: cameraTiltDeg(camera),
    shadowed: clicks.shadowed ?? null,
  };
}

/** Mean, standard error of the mean and effective pixel count of the pixels of one quad. */
export function readWindow(
  image: ImageLike,
  quad: { x: number; y: number }[],
  id = '',
): WindowReading {
  const px = quadPixels(image, quad, true);
  const n = px.n;
  const mean = [0, 0, 0];
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) mean[c] += px.rgb[3 * i + c] / n;
  const at = new Map<number, number>();
  for (let i = 0; i < n; i++)
    at.set(
      Math.floor(px.pos![2 * i + 1]) * 1e5 + Math.floor(px.pos![2 * i]),
      i,
    );
  const se: number[] = [],
    rhos: number[] = [];
  let nEffMin = Infinity;
  for (let c = 0; c < 3; c++) {
    const r = (i: number) => px.rgb[3 * i + c] - mean[c];
    let v = 0;
    for (let i = 0; i < n; i++) v += r(i) ** 2;
    let sx = 0,
      vx = 0,
      sy = 0,
      vy = 0;
    for (let i = 0; i < n; i++) {
      const key =
        Math.floor(px.pos![2 * i + 1]) * 1e5 + Math.floor(px.pos![2 * i]);
      const a = at.get(key + 1);
      const b = at.get(key + 1e5);
      if (a !== undefined) {
        sx += r(i) * r(a);
        vx += r(i) ** 2;
      }
      if (b !== undefined) {
        sy += r(i) * r(b);
        vy += r(i) ** 2;
      }
    }
    const rho = Math.min(
      0.99,
      Math.max(0, ((vx ? sx / vx : 0) + (vy ? sy / vy : 0)) / 2),
    );
    const nEff = (n * (1 - rho)) / (1 + rho);
    rhos.push(rho);
    nEffMin = Math.min(nEffMin, nEff);
    se.push(Math.sqrt(v / Math.max(1, n - 1) / Math.max(1, nEff)));
  }
  return {
    id,
    n,
    nEff: nEffMin,
    rho: Math.max(...rhos),
    mean,
    se,
    quad,
  };
}

export interface T1Reading {
  measured: T1Measured;
  windows: WindowReading[];
  registration: Registration;
  source: LoadedPhoto['source'];
  /** what the shadow flags exclude (Amendment 1: a flagged window is excluded; a flagged reference pad drops its row) */
  excluded: { rows: number[]; units: string[] };
}

/**
 * The readings of every registered window of the photo, as `T1Measured`, and what the shadow flags exclude
 * (preregistration, Amendment 1). `measured` holds all windows, flagged or not: `scoreT1` drops the excluded ones.
 */
export function measureT1(clicks: ClicksFile, photo: LoadedPhoto): T1Reading {
  const registration = registerT1(clicks, photo);
  const windows = t1Windows().map((w) => {
    const q = projectQuad(registration.camera, w.corners3d);
    return readWindow(photo.image, q, w.id);
  });
  const byId = new Map(windows.map((w) => [w.id, w]));
  const sample = (id: string) => ({
    mean: byId.get(id)!.mean,
    se: byId.get(id)!.se,
  });
  const rows: T1Measured['rows'] = {};
  for (const row of [0, 1])
    rows[String(row)] = {
      K: byId.get(`K pad row ${row + 1}`)!.mean,
      W: byId.get(`W pad row ${row + 1}`)!.mean,
    };
  const samples: T1Measured['samples'] = {};
  for (const u of T1_UNITS) {
    if (u.kind === 'pad') continue;
    if (u.kind === 'cap') samples[u.id] = sample(u.id);
    else {
      const key = u.id; // 'tile M' -> samples 'tile M K' / 'tile M W'
      samples[`${key} K`] = sample(`${u.id} K`);
      samples[`${key} W`] = sample(`${u.id} W`);
    }
  }
  const flagged = new Set(registration.shadowed ?? []);
  const rowsOut = [0, 1].filter(
    (r) =>
      flagged.has(`K pad row ${r + 1}`) || flagged.has(`W pad row ${r + 1}`),
  );
  return {
    measured: { rows, samples },
    windows,
    registration,
    source: photo.source,
    excluded: { rows: rowsOut, units: [...flagged] },
  };
}
