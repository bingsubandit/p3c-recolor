// Dry-run helper for the T1 scorer and the lighting check: synthetic click exports (the dev page's format) made by
// projecting the known 3D corners with a plausible camera, on the real DNG's sha256 and grid. The camera is a GUESS (the
// plate is not located in the photo), so the window readings of a dry run are meaningless numbers: it only shows that the
// scorers run end to end and write their tables.
//   KIND=T1|N IMAGE=<dng> OUT=<dir> [NCAM=2] npx vitest run -c sims/vitest.sims.config.ts sims/dryrun_clicks.sim.ts
// T1: the 8 fit + 3 check corners of devT1.ts, long axis along the photo's long side, written as T1_<stem>[_b].clicks.json.
// N:  piece A of plate A', front view (F), written as N_A_F_<stem>[_b].clicks.json.
import { it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { project } from '../src/lib/calibration/v3/camera';
import {
  buildClicksFile,
  checkTargets,
  fitTargets,
  platePrimeDescriptor,
  type MarkedPoint,
} from '../src/lib/calibration/v3/clicks';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import type { CameraModel, V3 } from '../src/lib/calibration/v3/types';
import { T1_SLOT, t1Descriptor } from '../src/lib/devT1';

const kind = process.env.KIND,
  image = process.env.IMAGE,
  outDir = process.env.OUT;
const nCam = Number(process.env.NCAM ?? 2);

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: V3): V3 => {
  const n = Math.hypot(...a);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Pinhole at `from` looking at `at`, image-down along the projection of `down`, focal f px, principal point at the centre. */
function camera(
  from: V3,
  at: V3,
  down: V3,
  f: number,
  W: number,
  H: number,
): CameraModel {
  const zc = norm(sub(at, from));
  const yc = norm(sub(down, zc.map((v) => v * dot(down, zc)) as V3));
  const xc = cross(yc, zc);
  const R = [xc, yc, zc];
  const t = R.map((r) => -dot(r, from));
  const K = [f, 0, W / 2, 0, f, H / 2, 0, 0, 1];
  const P: number[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++) {
      const m = (r: number) => (j < 3 ? R[r][j] : t[r]);
      P.push(K[3 * i] * m(0) + K[3 * i + 1] * m(1) + K[3 * i + 2] * m(2));
    }
  return { kind: 'dlt', P, rmsPx: 0 };
}
/** focal length (px) at which the points span `frac` of the image's larger extent, by scaling an f = 1000 projection */
function focalFor(
  make: (f: number) => CameraModel,
  pts: V3[],
  W: number,
  H: number,
  frac: number,
): number {
  const c = make(1000);
  const ps = pts.map((p) => project(c, p));
  const sx = Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
  const sy = Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y));
  return 1000 * Math.min((frac * W) / sx, (frac * H) / sy);
}

it.skipIf(!kind || !image || !outDir)(
  'dry-run clicks',
  async () => {
    const buf = readFileSync(image!);
    const sha = createHash('sha256').update(buf).digest('hex');
    const dec = await readDngFile(new Blob([new Uint8Array(buf)]), 2400);
    const W = dec.image.width,
      H = dec.image.height;
    const stem = image!.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
    mkdirSync(outDir!, { recursive: true });
    const mk =
      (cam: CameraModel) =>
      (w: V3): MarkedPoint => {
        const p = project(cam, w);
        return { raw: p, pt: p, status: 'manual' };
      };

    for (let k = 0; k < nCam; k++) {
      const sfx = k ? `_${String.fromCharCode(97 + k)}` : '';
      if (kind === 'T1') {
        const d = t1Descriptor();
        const targets = d.targets(T1_SLOT)!;
        const checkWorlds = d.checks(T1_SLOT);
        const at: V3 = [128, 128, 1];
        // long axis (x) along the photo's long side; a few degrees of tilt and a different eye point per camera
        const down: V3 = W < H ? [1, 0, 0] : [0, 1, 0];
        const from: V3 = [128 + 25 * k, 128 - 40 * k, 400];
        const make = (f: number) => camera(from, at, down, f, W, H);
        const cam = make(
          focalFor(make, [...targets, ...checkWorlds], W, H, 0.85),
        );
        const f = buildClicksFile({
          appVersion: 'dry-run',
          plate: d.name,
          slot: T1_SLOT,
          image: { name: `${stem}.dng`, sha256: sha, width: W, height: H },
          targets,
          points: targets.map(mk(cam)),
          checkWorlds,
          checks: checkWorlds.map(mk(cam)),
          camera: cam,
          exclusions: [],
          shadowed: k ? ['cap M cavity 18'] : [],
        });
        writeFileSync(
          join(outDir!, `T1_${stem}${sfx}.clicks.json`),
          JSON.stringify(f, null, 2),
        );
      } else {
        const pl = cmykwPlan();
        const d = platePrimeDescriptor(pl);
        const slot = d.slots.find((s) => s.view === 'F' && s.piece === 0)!;
        const targets = fitTargets(pl, 'F', 0, d.scheme);
        const checkWorlds = checkTargets(pl, 'F', 0, d.scheme);
        const cx = targets.reduce((s, p) => s + p[0], 0) / targets.length;
        const cy = targets.reduce((s, p) => s + p[1], 0) / targets.length;
        const at: V3 = [cx, cy, 4];
        const from: V3 = [cx + 10 * k, cy - 160, 90 + 20 * k];
        const make = (f: number) => camera(from, at, [0, 0, -1], f, W, H);
        const cam = make(
          focalFor(make, [...targets, ...checkWorlds], W, H, 0.8),
        );
        const f = buildClicksFile({
          appVersion: 'dry-run',
          plate: d.name,
          scheme: d.scheme,
          slot,
          image: { name: `${stem}.dng`, sha256: sha, width: W, height: H },
          targets,
          points: targets.map(mk(cam)),
          checkWorlds,
          checks: checkWorlds.map(mk(cam)),
          camera: cam,
          exclusions: [],
        });
        writeFileSync(
          join(outDir!, `N_A_F_${stem}${sfx}.clicks.json`),
          JSON.stringify(f, null, 2),
        );
      }
    }
    console.log(
      `${nCam} synthetic click export(s) for ${stem} (${W} x ${H}) -> ${outDir}`,
    );
  },
  120_000,
);
