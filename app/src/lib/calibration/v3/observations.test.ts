import { describe, expect, it } from 'vitest';
import type { Observation } from '../../lightmodel/calibrate';
import type { Model } from '../../lightmodel/model';
import { DEFAULT_BLACK_BASE, DEFAULT_WHITE_BASE } from '../measure';
import { cameraCentre } from './camera';
import { layoutBoxes } from './layout';
import { buildObservationsV3, legacyToV2 } from './observations';
import { sceneCamera, cmykwPlan } from './synth';
import type { MeasuredV3, PlateV3Plan, RawReading } from './types';

const hash = (id: string): number => {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};

/** Fabricated readings for every box of a photo: dark references, bright pins, hashed samples. */
function measured(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  drop: string[] = [],
  mod: (r: RawReading) => RawReading = (r) => r,
): MeasuredV3 {
  const { cam } = sceneCamera(plan, photo);
  const boxes = layoutBoxes(plan, photo);
  const readings = boxes
    .filter((b) => !drop.includes(b.id))
    .map((b) => {
      const h = hash(b.id);
      const dark =
        b.feature === 'refK' ||
        b.feature === 'baseK' ||
        (b.feature === 'wedgeK' && b.tile === 0);
      const base = dark ? 0.02 : 0.15 + (h % 1000) / 2000;
      return mod({
        id: b.id,
        lin: [base, base * 1.1, base * 0.9] as [number, number, number],
        n: 100,
        clipFrac: 0,
        crushFrac: 0,
        spread: 0.02,
      });
    });
  return { camera: cam, readings, features: boxes, issues: [] };
}

const plan = cmykwPlan();
const both = () => ({ F: measured(plan, 'F'), T: measured(plan, 'T') });

describe('feature table', () => {
  const { obs, dropped } = buildObservationsV3(plan, both());
  const of = (id: string) => obs.find((o) => o.id === id)!;

  it('has the expected counts per feature and photo', () => {
    expect(dropped).toEqual([]);
    const count = (f: string) => obs.filter((o) => o.feature === f).length;
    for (const f of ['wall', 'skinK', 'skinW', 'roofF'])
      expect(count(f)).toBe(20);
    for (const f of ['top', 'roofT']) expect(count(f)).toBe(20);
    expect(count('wedgeK')).toBe(16);
    expect(count('wedgeW')).toBe(16);
    expect(obs.filter((o) => o.photo === 'F')).toHaveLength(80);
    expect(obs.filter((o) => o.photo === 'T')).toHaveLength(72);
    expect(new Set(obs.map((o) => o.id)).size).toBe(obs.length);
  });

  it('describes a wall: 3 loops over the cavity, cores as references', () => {
    const o = of('F:wall:2');
    expect(o.recipe).toEqual({ comps: [0, 3], ratios: [0.8, 0.2] });
    expect(o.orient).toBe('wall');
    expect(o.sigma).toBe(1.2);
    expect(o.geometry).toMatchObject({
      mode: 'face',
      theta: 90,
      layer: 0.2,
      backing: {
        kind: 'cavity',
        farWall: { recipe: { comps: [0, 3], ratios: [0.8, 0.2] } },
        then: { kind: 'escape' },
      },
    });
    expect(o.geometry.depth).toBeCloseTo(1.26, 12);
    const b = o.geometry.backing;
    if (!('kind' in b) || b.kind !== 'cavity')
      throw new Error('cavity expected');
    expect(b.gap).toBeCloseTo(8 - 2 * 1.26, 12);
    expect(b.farWall.depth).toBeCloseTo(1.26, 12);
    expect(o.ref!.k.recipe).toEqual({ comps: [3], ratios: [1] });
    expect(o.ref!.w.recipe).toEqual({ comps: [4], ratios: [1] });
    expect(o.ref!.k.geometry).toMatchObject({
      mode: 'face',
      theta: 90,
      depth: 8,
      backing: { kind: 'escape' },
    });
    expect(o.refModelDependent).toBeUndefined();
  });

  it('describes skins over the K and W cores', () => {
    for (const [f, mat] of [
      ['skinK', 3],
      ['skinW', 4],
    ] as const) {
      const o = of(`F:${f}:0`);
      expect(o.geometry.depth).toBe(0.42);
      expect(o.geometry.backing).toEqual({
        kind: 'solid',
        material: mat,
        thickness: 8 - 0.42,
        then: { kind: 'escape' },
      });
      expect(o.recipe).toEqual({ comps: [0], ratios: [1] });
      expect(o.sigma).toBe(1.2);
    }
  });

  it('describes roofs, tops and the wedge', () => {
    const rf = of('F:roofF:4');
    expect(rf.geometry).toMatchObject({ mode: 'face', theta: 45 });
    expect(rf.orient).toBe('roof');
    expect(rf.sigma).toBe(1.5);
    const top = of('T:top:4');
    expect(top.geometry).toMatchObject({ mode: 'top', theta: 0 });
    expect(top.geometry.depth).toBeCloseTo(1.0, 12);
    const tb = top.geometry.backing;
    if (!('kind' in tb) || tb.kind !== 'cavity')
      throw new Error('cavity expected');
    expect(tb.gap).toBeCloseTo(13, 12);
    expect(tb.then).toMatchObject({ kind: 'solid', material: 3, thickness: 1 });
    expect(top.ref!.k.geometry.backing).toMatchObject({
      kind: 'lambert',
      r: 0.9,
    });
    expect(top.ref!.w.geometry.mode).toBe('top');
    expect(of('T:roofT:4').geometry.theta).toBe(45);
    const w = of('T:wedgeW:2:3');
    expect(w.recipe).toEqual({ comps: [2], ratios: [1] });
    expect(w.geometry.depth).toBe(0.8);
    expect(w.geometry.window).toMatchObject({
      x0: 1.7,
      x1: 4,
      xEdge: 0,
      left: { kind: 'solid', material: 3 },
      right: { kind: 'solid', material: 4 },
    });
    expect(of('T:wedgeK:2:3').geometry.window).toMatchObject({
      x0: -4,
      x1: -1.7,
    });
    expect(w.ref!.k.geometry.depth).toBe(0);
    expect(w.sigma).toBe(1.5);
  });

  it('pairs references with the right readings', () => {
    const F = both().F;
    const r = (id: string) => F.readings.find((x) => x.id === id)!.lin;
    const o = of('F:skinW:5');
    expect(o.ref!.k.raw).toEqual(r('F:refK:5'));
    expect(o.ref!.w.raw).toEqual(r('F:refW:5'));
    // wall references are scaled by the pins' vertical ratio
    const w = of('F:wall:5');
    const v = [0, 1, 2].map((c) => {
      const q = [5, 6].map(
        (k) => r(`F:pinMid:${k}`)[c] / r(`F:pinLow:${k}`)[c],
      );
      return (q[0] + q[1]) / 2;
    });
    w.ref!.w.raw.forEach((x, c) =>
      expect(x).toBeCloseTo(r('F:refW:5')[c] * v[c], 12),
    );
    // T: the white reference is the mean of the pins either side
    const T = both().T;
    const t = (id: string) => T.readings.find((x) => x.id === id)!.lin;
    const top = of('T:top:7');
    top.ref!.w.raw.forEach((x, c) =>
      expect(x).toBeCloseTo((t('T:refW:7')[c] + t('T:refW:8')[c]) / 2, 12),
    );
    expect(top.ref!.k.raw).toEqual(t('T:baseK:7'));
    // wedge: bare tile halves of the same group
    const wd = of('T:wedgeK:1:2');
    expect(wd.ref!.k.raw).toEqual(t('T:wedgeK:1:0'));
    expect(wd.ref!.w.raw).toEqual(t('T:wedgeW:1:0'));
  });

  it('references front roofs to the solo K and W roofs', () => {
    const rf = of('F:roofF:4');
    const F = both().F;
    const r = (id: string) => F.readings.find((x) => x.id === id)!.lin;
    // solo K is unit 12, solo W is unit 9
    const ratio = (c: number, j: number) =>
      (r(`F:pinMid:4`)[c] + r(`F:pinMid:5`)[c]) /
      (r(`F:pinMid:${j}`)[c] + r(`F:pinMid:${j + 1}`)[c]);
    rf.ref!.k.raw.forEach((x, c) =>
      expect(x).toBeCloseTo(r('F:roofF:12')[c] * ratio(c, 12), 12),
    );
    rf.ref!.w.raw.forEach((x, c) =>
      expect(x).toBeCloseTo(r('F:roofF:9')[c] * ratio(c, 9), 12),
    );
    expect(rf.ref!.k.recipe).toEqual({ comps: [3], ratios: [1] });
  });
});

describe('psi', () => {
  it('follows the measured camera, per feature, with the kernel sign convention', () => {
    const { obs } = buildObservationsV3(plan, both());
    const g = (id: string) => obs.find((o) => o.id === id)!.geometry;
    // in-plane elevation of the camera centre from a feature box's centre
    const elev = (photo: 'F' | 'T', id: string) => {
      const c = cameraCentre(sceneCamera(plan, photo).cam);
      const q = layoutBoxes(plan, photo).find((b) => b.id === id)!.corners3d;
      const y = q.reduce((s, p) => s + p[1], 0) / 4,
        z = q.reduce((s, p) => s + p[2], 0) / 4;
      return (Math.atan2(c[2] - z, y - c[1]) * 180) / Math.PI;
    };
    const wall = g('F:wall:0').psi;
    expect(wall).toBeGreaterThan(13);
    expect(wall).toBeLessThan(17);
    expect(wall).toBeCloseTo(elev('F', 'F:wall:0'), 1);
    // a front roof (normal 45 degrees up) sees the camera below its normal: psi = 45 - e > 0
    expect(g('F:roofF:0').psi).toBeCloseTo(45 - elev('F', 'F:roofF:0'), 1);
    // the T camera is straight above y = 30, behind the units (e > 90): the top sees it leaning back
    const top = g('T:top:0').psi;
    expect(top).toBeLessThan(0);
    expect(top).toBeGreaterThan(-3);
    expect(top).toBeCloseTo(90 - elev('T', 'T:top:0'), 1);
    // and the roof sees it more than 45 degrees above its normal
    expect(g('T:roofT:0').psi).toBeCloseTo(45 - elev('T', 'T:roofT:0'), 1);
    expect(g('T:roofT:0').psi).toBeLessThan(-45);
  });

  it('takes explicit angles', () => {
    const { obs } = buildObservationsV3(plan, both(), { psiF: 25, psiT: 8 });
    const g = (id: string) => obs.find((o) => o.id === id)!.geometry;
    expect(g('F:wall:3').psi).toBe(25);
    expect(g('F:skinK:3').psi).toBe(25);
    expect(g('F:roofF:3').psi).toBe(20);
    expect(g('T:top:3').psi).toBe(8);
    expect(g('T:wedgeW:0:1').psi).toBe(8);
    expect(g('T:roofT:3').psi).toBe(-37);
  });
});

describe('fallbacks and flags', () => {
  it('takes a neighbour K reference when a unit reading is missing', () => {
    const F = measured(plan, 'F', ['F:refK:5']);
    const { obs } = buildObservationsV3(plan, { F });
    const o = obs.find((x) => x.id === 'F:wall:5')!;
    const nb = F.readings.find((r) => r.id === 'F:refK:4')!;
    expect(o.ref!.k.raw[0]).toBeCloseTo(nb.lin[0] * 1, 0);
    expect(o.warnings.join(' ')).toMatch(
      /K reference taken from a neighbouring/,
    );
    expect(obs.find((x) => x.id === 'F:wall:6')!.warnings).toEqual([]);
  });

  it('skips a glared K reference and takes the neighbour', () => {
    const F = measured(plan, 'F', [], (r) =>
      r.id === 'F:refK:5' ? { ...r, lin: [0.4, 0.4, 0.4] } : r,
    );
    const { obs } = buildObservationsV3(plan, { F });
    const o = obs.find((x) => x.id === 'F:skinK:5')!;
    expect(o.ref!.k.raw[0]).toBeCloseTo(0.02);
    expect(o.warnings.join(' ')).toMatch(/neighbouring/);
  });

  it('falls back to a single point when no K reference exists', () => {
    const T = measured(
      plan,
      'T',
      plan.units.map((_, i) => `T:baseK:${i}`),
    );
    const { obs } = buildObservationsV3(plan, { T });
    const o = obs.find((x) => x.id === 'T:top:3')!;
    expect(o.ref).toBeNull();
    expect(o.warnings.join(' ')).toMatch(/no usable K reference/);
  });

  it('drops observations without a reading and reports why', () => {
    const F = measured(plan, 'F', ['F:wall:3']);
    const { obs, dropped } = buildObservationsV3(plan, { F });
    expect(dropped).toEqual([{ id: 'F:wall:3', reason: 'no reading' }]);
    expect(obs.some((o) => o.id === 'F:wall:3')).toBe(false);
  });

  it('inflates sigma and warns on clipped samples', () => {
    const F = measured(plan, 'F', [], (r) =>
      r.id === 'F:wall:2' ? { ...r, clipFrac: 0.2 } : r,
    );
    const { obs } = buildObservationsV3(plan, { F });
    const o = obs.find((x) => x.id === 'F:wall:2')!;
    expect(o.sigma).toBe(2.4);
    expect(o.warnings.join(' ')).toMatch(/clipped/);
  });

  it('marks observations with a translucent K reference as model dependent', () => {
    const { obs } = buildObservationsV3(
      { ...plan, refTranslucent: true },
      both(),
    );
    expect(obs.every((o) => !o.ref || o.refModelDependent === true)).toBe(true);
    expect(obs.some((o) => o.refModelDependent)).toBe(true);
  });

  it('uses the mirror interior on request', () => {
    const { obs } = buildObservationsV3(plan, both(), { interior: 'mirror' });
    expect(obs.find((o) => o.id === 'F:wall:0')!.geometry.backing).toEqual({
      kind: 'mirror',
    });
  });

  it('builds only the photos given', () => {
    const { obs } = buildObservationsV3(plan, { T: measured(plan, 'T') });
    expect(obs.every((o) => o.photo === 'T')).toBe(true);
    expect(obs).toHaveLength(72);
  });
});

describe('skin 0.84', () => {
  it('changes the skin depth and the core thickness', () => {
    const p = cmykwPlan(0.84);
    const { obs } = buildObservationsV3(p, {
      F: measured(p, 'F'),
    });
    const o = obs.find((x) => x.id === 'F:skinW:0')!;
    expect(o.geometry.depth).toBe(0.84);
    expect(o.geometry.backing).toMatchObject({
      kind: 'solid',
      thickness: 8 - 0.84,
    });
    // walls keep the 3 loops
    expect(obs.find((x) => x.id === 'F:wall:0')!.geometry.depth).toBeCloseTo(
      1.26,
    );
  });
});

describe('legacyToV2', () => {
  const model = {
    filaments: [],
    rback: 0.93,
    ri: 0.6,
    layer: 0.2,
    depth: 1.2,
  } as unknown as Model;
  const legacy: Observation[] = [
    {
      slots: [0, 3],
      ratios: [0.7, 0.3],
      angle: 90,
      measuredLin: [0.1, 0.2, 0.3],
    },
    { slots: [1], ratios: [1], angle: 30, measuredLin: [0.4, 0.3, 0.2] },
  ];
  it('maps to faces with the mirror backing and the fixed bases', () => {
    const out = legacyToV2(legacy, model);
    expect(out).toHaveLength(2);
    expect(out[0].geometry).toMatchObject({
      mode: 'face',
      theta: 90,
      depth: 1.2,
      layer: 0.2,
      backing: { kind: 'mirror' },
    });
    expect(out[1].geometry.theta).toBe(30);
    expect(out[0].raw).toEqual([0.1, 0.2, 0.3]);
    expect(out[0].recipe).toEqual({ comps: [0, 3], ratios: [0.7, 0.3] });
    expect(out[0].ref!.k.raw).toEqual([...DEFAULT_BLACK_BASE]);
    expect(out[0].ref!.w.raw).toEqual([...DEFAULT_WHITE_BASE]);
    expect(out[0].ref!.k.recipe).toEqual({ comps: [3], ratios: [1] });
    expect(out[0].ref!.w.recipe).toEqual({ comps: [4], ratios: [1] });
    expect(out[0].ref!.k.geometry.theta).toBe(90);
  });

  it('round-trips the normalised value through the two-point formula', () => {
    const o = legacyToV2(legacy, model)[0];
    // with references predicted at the fixed bases, q maps back to the old value
    o.raw.forEach((x, c) => {
      const k = o.ref!.k.raw[c],
        w = o.ref!.w.raw[c];
      const q = (x - k) / (w - k);
      expect(k + q * (w - k)).toBeCloseTo(legacy[0].measuredLin[c], 12);
    });
  });
});
