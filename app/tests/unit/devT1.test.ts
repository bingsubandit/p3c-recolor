import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkErrors,
  fitCamera,
  project,
} from '../../src/lib/calibration/v3/camera';
import {
  buildClicksFile,
  parseClicksFile,
  principalOf,
} from '../../src/lib/calibration/v3/clicks';
import type { CameraModel, V3 } from '../../src/lib/calibration/v3/types';
import {
  ARC_INSET,
  T1_BASE,
  T1_CHECK,
  T1_FIT,
  T1_SLOT,
  T1_UNITS,
  T1_UNIT_IDS,
  cameraTiltDeg,
  t1Descriptor,
  t1Windows,
} from '../../src/lib/devT1';
import { devPlate, type DevManifest } from '../../src/lib/devTasks';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const layout = JSON.parse(
  readFileSync(
    join(repo, 'project', 'test-prints', 'T1', 'layout.json'),
    'utf8',
  ),
) as {
  base: number[];
  units: {
    row: number;
    label: string;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    z1: number;
    xsplit?: number;
  }[];
};
const manifest = JSON.parse(
  readFileSync(
    join(here, '..', '..', '..', 'data', 'dev-marking', 'tasks.json'),
    'utf8',
  ),
) as DevManifest;

/** The label of layout.json as printed (Amendment 1: the designed Y is magenta, M30W70 is Y30W70). */
const asPrinted = (l: string, row: number, k: 'K' | 'W' | null) =>
  k
    ? `${k} pad row ${row + 1}`
    : l
        .replace(' over K|W', '')
        .replace('M30W70', 'Y30W70')
        .replace(/\bY\b/g, 'M');

/** A pinhole camera looking at the plate centre from `from`, image y down (as the photos are). */
function lookAt(from: V3, f = 1500, w = 2016, h = 1512): CameraModel {
  const T: V3 = [128, 128, 1];
  const zc = norm([T[0] - from[0], T[1] - from[1], T[2] - from[2]]);
  const xc = norm(cross(zc, [0, 1, 0]));
  const yc = cross(zc, xc);
  const R = [xc, yc, zc];
  const t = R.map((r) => -(r[0] * from[0] + r[1] * from[1] + r[2] * from[2]));
  const K = [f, 0, w / 2, 0, f, h / 2, 0, 0, 1];
  const P: number[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++) {
      const m = (r: number) => (j < 3 ? R[r][j] : t[r]);
      P.push(K[3 * i] * m(0) + K[3 * i + 1] * m(1) + K[3 * i + 2] * m(2));
    }
  return { kind: 'dlt', P, rmsPx: 0 };
}
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: number[]) => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return a.map((x) => x / n) as V3;
};

describe('T1 geometry (dev page)', () => {
  it('matches project/test-prints/T1/layout.json, labels as printed', () => {
    expect(T1_BASE).toMatchObject({
      x0: layout.base[0],
      y0: layout.base[1],
      x1: layout.base[2],
      y1: layout.base[3],
    });
    expect(T1_UNITS).toHaveLength(layout.units.length);
    layout.units.forEach((l, i) => {
      const u = T1_UNITS[i];
      const pad = l.label === 'K pad' ? 'K' : l.label === 'W pad' ? 'W' : null;
      expect(u.id).toBe(asPrinted(l.label, l.row, pad));
      expect([u.x0, u.x1, u.y0, u.y1, u.z1, u.row]).toEqual([
        l.x0,
        l.x1,
        l.y0,
        l.y1,
        l.z1,
        l.row,
      ]);
      expect(u.xsplit).toBe(l.xsplit);
    });
    expect(new Set(T1_UNIT_IDS).size).toBe(13);
  });
  it('the windows are the registered ones: 8 x 8 mm, tile halves 5.5 x 8 mm, inside their unit', () => {
    const w = t1Windows();
    expect(w).toHaveLength(6 + 4 + 3 * 2);
    for (const q of w) {
      const xs = q.corners3d.map((c) => c[0]);
      const ys = q.corners3d.map((c) => c[1]);
      const dx = Math.max(...xs) - Math.min(...xs);
      const dy = Math.max(...ys) - Math.min(...ys);
      const tile = q.kind === 'tile';
      expect(dx).toBeCloseTo(tile ? 5.5 : 8, 9);
      expect(dy).toBeCloseTo(8, 9);
      const u = T1_UNITS.find((x) =>
        [x.id, `${x.id} K`, `${x.id} W`].includes(q.id),
      )!;
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(u.x0);
      expect(Math.max(...xs)).toBeLessThanOrEqual(u.x1);
      expect(q.corners3d.every((c) => c[2] === u.z1)).toBe(true);
    }
    // seam inset 3 mm, outer edge inset 1.5 mm
    const k = w.find((q) => q.id === 'tile M K')!.corners3d;
    expect([k[0][0], k[1][0]]).toEqual([105.5, 111]);
    const wh = w.find((q) => q.id === 'tile M W')!.corners3d;
    expect([wh[0][0], wh[1][0]]).toEqual([117, 122.5]);
  });
  it('fit corners are 8 over the three heights, checks 3, all at known z; base corners at the arc extreme', () => {
    expect(T1_FIT).toHaveLength(8);
    expect(T1_CHECK).toHaveLength(3);
    expect(ARC_INSET).toBeCloseTo(1.1716, 4);
    const zs = new Set([...T1_FIT, ...T1_CHECK].map((c) => c.world[2]));
    expect([...zs].sort((a, b) => a - b)).toEqual([1, 6, 8.6, 12.6, 20.6]);
    // every top-face corner is a real corner of its unit
    for (const c of [...T1_FIT, ...T1_CHECK].filter((x) => x.world[2] > 1)) {
      const u = T1_UNITS.find(
        (x) =>
          x.z1 === c.world[2] &&
          [x.x0, x.x1].includes(c.world[0]) &&
          [x.y0, x.y1].includes(c.world[1]),
      );
      expect(u, JSON.stringify(c.world)).toBeTruthy();
    }
  });
  it('a camera fit on the 8 corners predicts the held-out checks, and the tilt follows the pose', () => {
    const desc = t1Descriptor();
    const worlds = desc.targets(T1_SLOT)!;
    const cks = desc.checks(T1_SLOT);
    for (const from of [
      [128, 128, 400],
      [128, -120, 330],
      [128, 40, 120],
    ] as V3[]) {
      const cam = lookAt(from);
      const pts = worlds.map((w) => ({ w, px: project(cam, w) }));
      const fit = fitCamera(
        pts.map((p) => ({ world: p.w, px: p.px })),
        { principal: principalOf(2016, 1512) },
      );
      expect(fit.rmsPx).toBeLessThan(1e-3);
      const e = checkErrors(
        fit,
        cks.map((w) => ({ world: w, px: project(cam, w) })),
      );
      expect(Math.max(...e)).toBeLessThan(1e-3);
      expect(Math.abs(cameraTiltDeg(fit) - cameraTiltDeg(cam))).toBeLessThan(
        0.01,
      );
      // 400 mm straight above: 0; the oblique poses tilt by atan(horizontal / height)
      const exp = Math.atan2(
        Math.hypot(from[0] - 128, from[1] - 128),
        from[2] - 1,
      );
      expect(cameraTiltDeg(cam)).toBeCloseTo((exp * 180) / Math.PI, 6);
    }
  });
});

describe('T1 dev tasks', () => {
  const t1 = manifest.tasks.filter((t) => t.plate === 'T1');
  it('six tasks on the DNGs, APC_0048 (primary) first, instructions for every corner, a shadow step', () => {
    expect(t1.map((t) => t.id)).toEqual(
      ['0048', '0047', '0049', '0050', '0051', '0052'].map(
        (n) => `t1-APC_${n}-dng`,
      ),
    );
    expect(t1[0].title).toContain('primary');
    for (const t of t1) {
      const plate = devPlate(t);
      expect(plate.id).toBe('T1');
      // the instructions are the plate's own sentences (devT1.ts), one per corner: not duplicated in the manifest
      const slot = plate.slots[0];
      expect(plate.targetLabels(slot)).toHaveLength(8);
      expect(plate.checkLabels?.(slot)).toHaveLength(3);
      expect(t.corners).toBeUndefined();
      expect(['t1', 't1-portrait']).toContain(t.schematic);
      expect(t.shadowUnits).toEqual(T1_UNIT_IDS);
      expect(t.staged).toBeFalsy();
      expect(manifest.photos[t.photo].source).toBe(`${t.photo}.dng`);
    }
  });
  it('the clicks file carries the shadow answer', () => {
    const desc = t1Descriptor();
    const f = buildClicksFile({
      appVersion: 't',
      plate: desc.name,
      slot: T1_SLOT,
      image: { name: 'APC_0050.jpg', sha256: 'ab', width: 2016, height: 1512 },
      targets: desc.targets(T1_SLOT)!,
      points: [],
      checkWorlds: desc.checks(T1_SLOT),
      checks: [],
      camera: null,
      exclusions: [],
      shadowed: ['W pad row 1', 'cap Y30W70'],
    });
    expect(parseClicksFile(JSON.stringify(f)).shadowed).toEqual([
      'W pad row 1',
      'cap Y30W70',
    ]);
    // none answered = absent; "no shadow" = an empty list
    const none = buildClicksFile({
      appVersion: 't',
      plate: desc.name,
      slot: T1_SLOT,
      image: f.image,
      targets: [],
      points: [],
      checkWorlds: [],
      checks: [],
      camera: null,
      exclusions: [],
      shadowed: [],
    });
    expect(none.shadowed).toEqual([]);
  });
});
