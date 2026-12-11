import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { project } from '../../src/lib/calibration/v3/camera';
import {
  buildClicksFile,
  type MarkedPoint,
} from '../../src/lib/calibration/v3/clicks';
import type { CameraModel, V3 } from '../../src/lib/calibration/v3/types';
import {
  T1_SLOT,
  T1_UNITS,
  t1Descriptor,
  cameraTiltDeg,
} from '../../src/lib/devT1';
import {
  syntheticMeasured,
  scoreT1,
  type T1Predictions,
} from '../../sims/t1Lib';
import {
  P3_TO_SRGB,
  measureT1,
  readWindow,
  type LoadedPhoto,
} from '../../sims/t1Measure';

const here = dirname(fileURLToPath(import.meta.url));
const P = JSON.parse(
  readFileSync(
    join(
      here,
      '..',
      '..',
      '..',
      'project',
      'test-prints',
      'T1',
      'predictions_amended.json',
    ),
    'utf8',
  ),
) as T1Predictions;

const W = 1000,
  H = 760;
/** pinhole above the base centre, tilted by `off` mm towards -y; image y down */
function camera(off: number): CameraModel {
  const f = 1500;
  const from: V3 = [128, 128 - off, 400];
  const T: V3 = [128, 128, 1];
  const sub = [T[0] - from[0], T[1] - from[1], T[2] - from[2]];
  const n = Math.hypot(sub[0], sub[1], sub[2]);
  const zc = sub.map((v) => v / n);
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  let xc = cross(zc, [0, 1, 0]);
  const xn = Math.hypot(xc[0], xc[1], xc[2]);
  xc = xc.map((v) => v / xn);
  const yc = cross(zc, xc);
  const R = [xc, yc, zc];
  const t = R.map((r) => -(r[0] * from[0] + r[1] * from[1] + r[2] * from[2]));
  const K = [f, 0, W / 2, 0, f, H / 2, 0, 0, 1];
  const Pm: number[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++) {
      const m = (r: number) => (j < 3 ? R[r][j] : t[r]);
      Pm.push(K[3 * i] * m(0) + K[3 * i + 1] * m(1) + K[3 * i + 2] * m(2));
    }
  return { kind: 'dlt', P: Pm, rmsPx: 0 };
}

/** A synthetic photo of the print: every unit's top painted with the colour `readings` give it (linear RGB). */
function photo(cam: CameraModel, model: 'planar' | 'atomic' | 'enclosure') {
  const meas = syntheticMeasured(P, model);
  const f32 = new Float32Array(W * H * 4).fill(0.5);
  const paint = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: number,
    c: number[],
  ) => {
    const q = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ].map(([x, y]) => project(cam, [x, y, z]));
    const xs = q.map((p) => p.x),
      ys = q.map((p) => p.y);
    for (
      let y = Math.floor(Math.min(...ys));
      y <= Math.ceil(Math.max(...ys));
      y++
    )
      for (
        let x = Math.floor(Math.min(...xs));
        x <= Math.ceil(Math.max(...xs));
        x++
      ) {
        // inside the (nearly axis-aligned) quad: test through the four edges
        const inside = q.every((a, i) => {
          const b = q[(i + 1) % 4];
          const s =
            (b.x - a.x) * (y + 0.5 - a.y) - (b.y - a.y) * (x + 0.5 - a.x);
          return (
            s *
              ((q[1].x - q[0].x) * (q[2].y - q[0].y) -
                (q[1].y - q[0].y) * (q[2].x - q[0].x)) >=
            0
          );
        });
        if (!inside || x < 0 || y < 0 || x >= W || y >= H) continue;
        for (let k = 0; k < 3; k++) f32[4 * (y * W + x) + k] = c[k];
      }
  };
  for (const u of [...T1_UNITS].sort((a, b) => a.z1 - b.z1)) {
    if (u.kind === 'pad') {
      const row = meas.rows[String(u.row)];
      paint(u.x0, u.y0, u.x1, u.y1, u.z1, u.id.startsWith('K') ? row.K : row.W);
    } else if (u.kind === 'cap')
      paint(u.x0, u.y0, u.x1, u.y1, u.z1, meas.samples[u.id].mean);
    else {
      paint(u.x0, u.y0, u.xsplit!, u.y1, u.z1, meas.samples[`${u.id} K`].mean);
      paint(u.xsplit!, u.y0, u.x1, u.y1, u.z1, meas.samples[`${u.id} W`].mean);
    }
  }
  const out: LoadedPhoto = {
    image: {
      width: W,
      height: H,
      data: new Uint8Array(W * H * 4),
      linear: true,
      dataF32: f32,
    },
    source: {
      kind: 'jpeg-display-p3',
      file: 'synthetic.jpg',
      sha256: 'ab'.repeat(32),
      width: W,
      height: H,
      decode: 'synthetic',
    },
  };
  return out;
}

function clicksFor(cam: CameraModel, shadowed?: string[]) {
  const d = t1Descriptor();
  const mk = (w: V3): MarkedPoint => {
    const p = project(cam, w);
    return { raw: p, pt: p, status: 'manual' };
  };
  const targets = d.targets(T1_SLOT)!;
  const checkWorlds = d.checks(T1_SLOT);
  return buildClicksFile({
    appVersion: 't',
    plate: d.name,
    slot: T1_SLOT,
    image: {
      name: 'synthetic.jpg',
      sha256: 'ab'.repeat(32),
      width: W,
      height: H,
    },
    targets,
    points: targets.map(mk),
    checkWorlds,
    checks: checkWorlds.map(mk),
    camera: cam,
    exclusions: [],
    shadowed,
  });
}

describe('T1 measurement pipeline (synthetic photo; no real photo is read)', () => {
  it('Display P3 to linear sRGB: white stays white, the red primary goes beyond sRGB', () => {
    for (const r of P3_TO_SRGB)
      expect(r.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(P3_TO_SRGB[0][0]).toBeGreaterThan(1);
    expect(P3_TO_SRGB[1][0]).toBeLessThan(0);
  });
  it('reads every registered window of a synthetic photo, and the rule chooses the model that made it', () => {
    for (const model of ['planar', 'atomic', 'enclosure'] as const) {
      const cam = camera(60);
      const ph = photo(cam, model);
      const r = measureT1(clicksFor(cam, []), ph);
      expect(r.windows).toHaveLength(16);
      const want = syntheticMeasured(P, model);
      for (const [k, v] of Object.entries(want.samples))
        v.mean.forEach((x, c) =>
          expect(r.measured.samples[k].mean[c]).toBeCloseTo(x, 4),
        );
      expect(r.registration.tiltDeg).toBeCloseTo(cameraTiltDeg(cam), 3);
      expect(r.registration.fitRmsPx).toBeLessThan(1e-3);
      const s = scoreT1(P, r.measured, r.excluded);
      expect(s.chosen).toBe(model);
      expect(s.skippedUnits).toEqual([]);
    }
  });
  it('a flat window has se 0 and n_eff = n for uncorrelated noise', () => {
    const f32 = new Float32Array(100 * 100 * 4);
    let seed = 1;
    const rnd = () =>
      (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
    for (let i = 0; i < 100 * 100; i++)
      for (let c = 0; c < 3; c++) f32[4 * i + c] = 0.5 + 0.1 * (rnd() - 0.5);
    const img = {
      width: 100,
      height: 100,
      data: new Uint8Array(0),
      linear: true as const,
      dataF32: f32,
    };
    const w = readWindow(img, [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ]);
    expect(w.n).toBe(6400);
    expect(w.rho).toBeLessThan(0.03);
    expect(w.nEff).toBeGreaterThan(0.9 * w.n);
    expect(w.mean[0]).toBeCloseTo(0.5, 2);
    expect(w.se[0]).toBeCloseTo(0.1 / Math.sqrt(12) / 80, 3);
  });
  it('shadow flags: a flagged window is excluded, a flagged cap-row pad drops that row, a flagged tile its shell', () => {
    const cam = camera(60);
    const ph = photo(cam, 'enclosure');
    const row0 = measureT1(clicksFor(cam, ['W pad row 1']), ph);
    expect(row0.excluded.rows).toEqual([0]);
    expect(scoreT1(P, row0.measured, row0.excluded).skippedUnits).toEqual([
      'cap M',
      'cap C',
      'cap Y30W70',
      'cap M cavity 6',
      'cap M cavity 18',
    ]);
    const one = measureT1(clicksFor(cam, ['cap C']), ph);
    expect(scoreT1(P, one.measured, one.excluded).skippedUnits).toEqual([
      'cap C',
    ]);
    const tile = measureT1(clicksFor(cam, ['tile M']), ph);
    expect(scoreT1(P, tile.measured, tile.excluded).skippedUnits).toEqual([
      'cap M',
      'cap M cavity 6',
      'cap M cavity 18',
      'swap M cap over C',
    ]);
    const tileRow = measureT1(clicksFor(cam, ['K pad row 2']), ph);
    expect(() => scoreT1(P, tileRow.measured, tileRow.excluded)).toThrow(
      /every unit is excluded/,
    );
  });
  it('refuses clicks made on another file or grid', () => {
    const cam = camera(0);
    const ph = photo(cam, 'planar');
    const bad = clicksFor(cam, []);
    expect(() =>
      measureT1(
        { ...bad, image: { ...bad.image, sha256: 'cd'.repeat(32) } },
        ph,
      ),
    ).toThrow(/another file/);
    expect(() =>
      measureT1({ ...bad, image: { ...bad.image, width: 999 } }, ph),
    ).toThrow(/grid/);
  });
});
