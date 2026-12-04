import { describe, expect, it } from 'vitest';
import type { Observation } from '../../lightmodel/calibrate';
import type { Model } from '../../lightmodel/model';
import { DEFAULT_BLACK_BASE, DEFAULT_WHITE_BASE } from '../measure';
import { cameraCentre } from './camera';
import { layoutBoxes } from './layout';
import { pinPlace } from './pins';
import { GEOM } from './plate';
import {
  buildObservationsV3,
  legacyToV2,
  PLATE_LAYER,
  TOP_SHELL_LAYERS,
} from './observations';
import { sceneCamera, cmykwPlan } from './synth';
import type { MeasuredV3, PlateV3Plan, RawReading } from './types';

const hash = (id: string): number => {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};

/**
 * Fabricated readings for every box of a photo type, one MeasuredV3 per piece that the photo shows: dark K pins and
 * bare wedge halves, bright W pins, hashed samples.
 */
function measured(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  drop: string[] = [],
  mod: (r: RawReading) => RawReading = (r) => r,
): MeasuredV3[] {
  return plan.pieces.flatMap((pc, piece) => {
    if (!pc.photos.includes(photo)) return [];
    const { cam } = sceneCamera(plan, photo, { piece });
    const boxes = layoutBoxes(plan, photo, undefined, piece);
    const readings = boxes
      .filter((b) => !drop.includes(b.id))
      .map((b) => {
        const h = hash(b.id);
        const dark =
          (b.feature.startsWith('pin') &&
            pinPlace(plan, b.unit ?? 0).colour === 'K') ||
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
    return [{ piece, camera: cam, readings, features: boxes, issues: [] }];
  });
}

const plan = cmykwPlan();
const both = () => ({ F: measured(plan, 'F'), T: measured(plan, 'T') });
const reading = (ms: MeasuredV3[], id: string) =>
  ms.flatMap((m) => m.readings).find((x) => x.id === id)!;
/** The reference of a unit patch, by hand: the same-colour pins either side of the unit, linear in x. */
const interp = (
  ms: MeasuredV3[],
  photo: 'F' | 'T',
  feature: string,
  colour: 'K' | 'W',
  unit: number,
  ids: [number, number],
): number[] => {
  const x = plan.units[unit].x0 + plan.geometry.uw / 2;
  // TODO(measure.ts, feat/v3-paper-raw): pinReference still takes the pin centre as x0 + geometry.pinw / 2 (pinw is
  // the 3 mm black width), 1.5 mm off for a 6 mm white pin; use pinPlace(plan, k).w / 2 in both places.
  const c = (k: number) => pinPlace(plan, k).x0 + plan.geometry.pinw / 2;
  const [a, b] = ids.map((k) => {
    expect(pinPlace(plan, k).colour).toBe(colour);
    return reading(ms, `${photo}:${feature}:${k}`).lin;
  });
  const t = (x - c(ids[0])) / (c(ids[1]) - c(ids[0]));
  return a.map((v, i) => v + (b[i] - v) * t);
};

describe('feature table', () => {
  const { obs, dropped } = buildObservationsV3(plan, both());
  const of = (id: string) => obs.find((o) => o.id === id)!;

  it('has the expected counts per feature and photo', () => {
    expect(dropped).toEqual([]);
    const count = (f: string) => obs.filter((o) => o.feature === f).length;
    for (const f of ['wall', 'skinK', 'skinW', 'roofF'])
      expect(count(f)).toBe(16);
    for (const f of ['top', 'roofT']) expect(count(f)).toBe(16);
    expect(count('wedgeK')).toBe(16);
    expect(count('wedgeW')).toBe(16);
    expect(obs.filter((o) => o.photo === 'F')).toHaveLength(64);
    expect(obs.filter((o) => o.photo === 'T')).toHaveLength(64);
    // the observation knows its piece
    expect(of('F:wall:12').piece).toBe(1);
    expect(of('F:wall:3').piece).toBe(0);
    expect(new Set(obs.map((o) => o.id)).size).toBe(obs.length);
  });

  it('describes a wall: 3 loops over the cavity, cores as references', () => {
    const o = of('F:wall:3'); // M80K20
    expect(o.recipe).toEqual({ comps: [1, 3], ratios: [0.8, 0.2] });
    expect(o.orient).toBe('wall');
    expect(o.sigma).toBe(1.2);
    expect(o.geometry).toMatchObject({
      mode: 'face',
      theta: 90,
      layer: 0.2,
      backing: {
        kind: 'cavity',
        farWall: { recipe: { comps: [1, 3], ratios: [0.8, 0.2] } },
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
    expect(tb.gap).toBeCloseTo(6, 12);
    // tied to the plate geometry: cavity from the top of the cores plus the floor shell to the roof less the top shell
    const shell = TOP_SHELL_LAYERS * PLATE_LAYER;
    expect(tb.gap).toBeCloseTo(GEOM.Z_TOP - GEOM.Z_W1 - 2 * shell, 12);
    expect(tb.then).toMatchObject({ kind: 'solid', material: 3, thickness: 1 });
    // both references are pin tops, solid all the way down to the base
    for (const r of [top.ref!.k, top.ref!.w]) {
      expect(r.geometry.mode).toBe('top');
      expect(r.geometry.depth).toBeCloseTo(13 - 1, 12);
      expect(r.geometry.backing).toEqual({ kind: 'escape' });
    }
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

  it('pairs every patch with the pins of its own height and orientation, interpolated in x', () => {
    const { F, T } = both();
    // unit 5: pins 5 (K, left) and 6 (W, right); the same-colour pins are 3, 7 and 4, 8 (two apart)
    const skinW = of('F:skinW:5');
    expect(skinW.ref!.k.raw).toEqual(interp(F, 'F', 'pinLow', 'K', 5, [5, 7]));
    expect(skinW.ref!.w.raw).toEqual(interp(F, 'F', 'pinLow', 'W', 5, [4, 6]));
    // the wall's references are the pin walls at the wall's height: no vertical rescaling
    const w = of('F:wall:5');
    expect(w.ref!.w.raw).toEqual(interp(F, 'F', 'pinMid', 'W', 5, [4, 6]));
    expect(w.ref!.k.raw).toEqual(interp(F, 'F', 'pinMid', 'K', 5, [5, 7]));
    // the front roof: pin roofs, 45 degrees, solid
    const rf = of('F:roofF:4');
    expect(rf.ref!.w.raw).toEqual(interp(F, 'F', 'pinRoofF', 'W', 4, [4, 6]));
    expect(rf.ref!.k.raw).toEqual(interp(F, 'F', 'pinRoofF', 'K', 4, [3, 5]));
    expect(rf.ref!.k.geometry).toMatchObject({
      theta: 45,
      backing: { kind: 'escape' },
    });
    expect(rf.ref!.k.recipe).toEqual({ comps: [3], ratios: [1] });
    expect(rf.ref!.w.recipe).toEqual({ comps: [4], ratios: [1] });
    // T: the top and the overhead roof
    const top = of('T:top:7');
    expect(top.ref!.w.raw).toEqual(interp(T, 'T', 'pinTop', 'W', 7, [6, 8]));
    expect(top.ref!.k.raw).toEqual(interp(T, 'T', 'pinTop', 'K', 7, [7, 5]));
    const rt = of('T:roofT:7');
    expect(rt.ref!.w.raw).toEqual(interp(T, 'T', 'pinRoofT', 'W', 7, [6, 8]));
    // piece B units use piece B's pins (numbered on from piece A's 9)
    const b = of('F:wall:13');
    expect(pinPlace(plan, 9 + 4).colour).toBe('W');
    expect(b.ref!.w.raw).toEqual(interp(F, 'F', 'pinMid', 'W', 13, [13, 15]));
    // wedge: bare tile halves of the same group
    const wd = of('T:wedgeK:1:2');
    expect(wd.ref!.k.raw).toEqual(reading(T, 'T:wedgeK:1:0').lin);
    expect(wd.ref!.w.raw).toEqual(reading(T, 'T:wedgeW:1:0').lin);
  });

  it('every unit has a black and a white pin of the same piece beside it', () => {
    for (const o of obs.filter((x) => x.unit !== undefined && x.ref)) {
      expect(o.ref!.k.recipe).toEqual({ comps: [3], ratios: [1] });
      expect(o.ref!.w.recipe).toEqual({ comps: [4], ratios: [1] });
    }
    expect(obs.filter((o) => o.unit !== undefined && !o.ref)).toEqual([]);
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
    // the T camera is straight above the middle of the piece: the tops see it within a few degrees of their normal
    const top = g('T:top:0').psi;
    expect(Math.abs(top)).toBeLessThan(3);
    expect(top).toBeCloseTo(90 - elev('T', 'T:top:0'), 1);
    expect(g('T:roofT:0').psi).toBeCloseTo(45 - elev('T', 'T:roofT:0'), 1);
    // each piece has its own camera: piece B's units are seen from where piece B's photo was taken
    const cB = cameraCentre(sceneCamera(plan, 'F', { piece: 1 }).cam);
    const q = layoutBoxes(plan, 'F', undefined, 1).find(
      (b) => b.id === 'F:wall:12',
    )!.corners3d;
    const eB =
      (Math.atan2(
        cB[2] - q.reduce((s, p) => s + p[2], 0) / 4,
        q.reduce((s, p) => s + p[1], 0) / 4 - cB[1],
      ) *
        180) /
      Math.PI;
    expect(g('F:wall:12').psi).toBeCloseTo(eB, 1);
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
  it('interpolates between the remaining same-colour pins when one is missing', () => {
    const F = measured(plan, 'F', ['F:pinMid:5']);
    const { obs } = buildObservationsV3(plan, { F });
    const o = obs.find((x) => x.id === 'F:wall:5')!;
    // K pins 3 and 7 straddle unit 5 now
    expect(o.ref!.k.raw).toEqual(interp(F, 'F', 'pinMid', 'K', 5, [3, 7]));
    expect(o.warnings).toEqual([]);
  });

  it('extrapolates at the end of a piece and says so', () => {
    const F = measured(plan, 'F');
    const { obs } = buildObservationsV3(plan, { F });
    // unit 0: pin 0 (W) and pin 1 (K); the K pins 1 and 3 are both on its right
    const o = obs.find((x) => x.id === 'F:wall:0')!;
    expect(o.warnings.join(' ')).toMatch(/K pin reference extrapolated/);
    expect(o.ref!.w.raw).toEqual(interp(F, 'F', 'pinMid', 'W', 0, [0, 2]));
    expect(obs.find((x) => x.id === 'F:wall:3')!.warnings).toEqual([]);
  });

  it('skips a glared K pin and interpolates between the next ones', () => {
    const F = measured(plan, 'F', [], (r) =>
      r.id === 'F:pinLow:5' ? { ...r, lin: [0.4, 0.4, 0.4] } : r,
    );
    const { obs } = buildObservationsV3(plan, { F });
    const o = obs.find((x) => x.id === 'F:skinK:5')!;
    expect(o.ref!.k.raw[0]).toBeCloseTo(0.02);
    expect(o.ref!.k.raw[0]).toBeLessThan(0.1);
  });

  it('falls back to a single point when no K pin reads', () => {
    const T = measured(
      plan,
      'T',
      plan.pieces[0].units.length
        ? Array.from({ length: 10 }, (_, k) => `T:pinTop:${k}`).filter(
            (_, k) => pinPlace(plan, k).colour === 'K',
          )
        : [],
    );
    const { obs } = buildObservationsV3(plan, { T });
    const o = obs.find((x) => x.id === 'T:top:3')!;
    expect(o.ref).toBeNull();
    expect(o.warnings.join(' ')).toMatch(/no usable K pin reference/);
    // piece B still has its pins
    expect(obs.find((x) => x.id === 'T:top:14')!.ref).not.toBeNull();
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
    expect(obs).toHaveLength(64);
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
