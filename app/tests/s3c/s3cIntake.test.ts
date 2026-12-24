import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RGB } from '../../src/lib/color';
import {
  REAL_MEASUREMENTS_PATH,
  assertWritable,
  diffuserReflectance,
  kStrayLimit,
  layoutFromAssignment,
  pooledRelativeSd,
  pooledRepeatDE,
  pooledRepeatSd,
  runIntake,
  type CouponMeasurement,
  type Layout,
} from '../../src/lib/calibration/s3c/s3cIntake';
import {
  makeSession,
  type SynthTruth,
} from '../../src/lib/calibration/s3c/s3cSynth';

const layout: Layout = layoutFromAssignment(
  JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        '../../../project/test-prints/s3c-job1/assignment.json',
      ),
      'utf8',
    ),
  ),
);
const tiles = layout.coupons.filter((c) => c.kind === 'tile');
const idx = (n: string) => tiles.findIndex((c) => c.name === n);
// a toy truth: smooth, distinct per coupon, channel-dependent
const truth: SynthTruth = {
  refl: (n, o) => {
    const i = idx(n);
    const b = o === 'K' ? 0.05 : 0.35;
    return [b + 0.02 * i, b + 0.015 * i, b + 0.01 * i];
  },
  T: (n) => {
    const i = idx(n);
    return [0.8 - 0.05 * i, 0.7 - 0.04 * i, 0.6 - 0.03 * i];
  },
  rd: [0.62, 0.6, 0.58],
};
const onlyB1 = (id: string) => /^(open_1|samples_b1_|dark_b1_)/.test(id);
const named = (m: { coupons: CouponMeasurement[] }, sub: string) =>
  m.coupons.find((c) => c.name.includes(sub))!;

describe('s3c intake on synthetic sessions', () => {
  const s = makeSession(layout, truth, { seed: 3 });
  const m = runIntake(s.manifest, (p) => s.images.get(p.id)!, layout, {});

  it('layout: fit and reserved tiles, fins skipped', () => {
    expect(tiles).toHaveLength(10 + 5);
    expect(layout.coupons.some((c) => c.kind === 'fin')).toBe(true);
  });

  it('recovers the planted reflected values, T, r_d, and is complete without the reserved', () => {
    expect(m.problems).toEqual([]);
    expect(Object.keys(m.reshoot)).toEqual([]);
    const fit = m.coupons.filter((c) => c.status === 'read');
    expect(fit.length).toBe(tiles.filter((c) => c.role === 'fit').length);
    for (const c of fit) {
      for (const o of ['K', 'W'] as const) {
        const t = truth.refl(c.name, o);
        const got = c.reflected!.over[o]!.lin;
        got.forEach((v, k) => expect(Math.abs(v - t[k])).toBeLessThan(0.012));
        expect(c.reflected!.over[o]!.repeats).toHaveLength(2);
      }
      const T = truth.T(c.name);
      c.backlit!.T.forEach((v, k) => {
        expect(v).not.toBeNull();
        expect(Math.abs((v as number) - T[k])).toBeLessThan(0.015);
      });
    }
    m.rd!.rd.forEach((v, k) =>
      expect(Math.abs(v - truth.rd[k])).toBeLessThan(0.02),
    );
    expect(m.rd!.unanchored).toBe(false);
    expect(m.complete).toBe(true);
    expect(m.sigmaRep.pairsT).toBeGreaterThan(5);
    expect(m.sigmaRep.T[0]).toBeLessThan(0.01);
  });

  it('never reads the reserved coupons without the unlock, and reads them with it', () => {
    const res = m.coupons.filter((c) => c.role === 'reserved');
    expect(res).toHaveLength(3);
    expect(
      res.every(
        (c) => c.status === 'reserved: locked' && !c.reflected && !c.backlit,
      ),
    ).toBe(true);
    // only the photos that carry the reserved 6 mm clear coupon (its group, its backlit group): the unlock is the point
    const sub = {
      ...s.manifest,
      photos: s.manifest.photos.filter((p) =>
        /^(refl_g1_|open_1|samples_b1_|dark_b1_)/.test(p.id),
      ),
    };
    const u = runIntake(sub, (p) => s.images.get(p.id)!, layout, {
      reservedUnlock: 'deadbeef',
    });
    const r = named(u, 'RESERVED clear PETG tile 6');
    expect(r.status).toBe('read');
    expect(u.reservedUnlock).toBe('deadbeef');
  });

  it('a clipped frame is a reshoot, not a substitution', () => {
    const c = makeSession(layout, truth, {
      seed: 3,
      gainOf: { refl_g2_W_1: 1.4 },
      only: (id) => id.startsWith('refl_g2'),
    });
    const r = runIntake(c.manifest, (p) => c.images.get(p.id)!, layout, {});
    expect(r.complete).toBe(false);
    expect(
      Object.keys(r.reshoot).some((k) => k.startsWith('refl_g2_W_1/')),
    ).toBe(true);
    const t = named(r, 'teal PETG tile 1 mm');
    expect(t.status).toBe('incomplete');
    // the other repeat of that coupon is untouched, its value is not copied over the failed one
    expect(t.reflected!.over.W!.repeats).toHaveLength(1);
  });

  it('flare above 0.5 % of open fails the blocked check and the frame is reshot', () => {
    const c = makeSession(layout, truth, {
      seed: 3,
      flare: 0.02,
      only: onlyB1,
    });
    const r = runIntake(c.manifest, (p) => c.images.get(p.id)!, layout, {});
    expect(r.complete).toBe(false);
    expect(r.checks.some((k) => k.id === 'blocked' && !k.pass)).toBe(true);
    expect(Object.values(r.reshoot).some((v) => /flare/.test(v))).toBe(true);
  });

  it('an open window above 85 % of full scale is refused', () => {
    const c = makeSession(layout, truth, {
      seed: 3,
      openLevel: 0.9,
      only: onlyB1,
    });
    const r = runIntake(c.manifest, (p) => c.images.get(p.id)!, layout, {});
    expect(r.checks.some((k) => k.id === 'open-level' && !k.pass)).toBe(true);
    expect(r.complete).toBe(false);
  });

  it('a K board with stray light fails the frame-4 check; no grey card leaves r_d unanchored', () => {
    const c = makeSession(layout, truth, {
      seed: 3,
      // twice the derived limit of the weakest channel (the old 0.03 is now inside it)
      kStray: 2 * Math.min(...truth.rd.map((r) => kStrayLimit(r))),
      greyCard: false,
      only: (id) => id.startsWith('rd_'),
    });
    const r = runIntake(c.manifest, (p) => c.images.get(p.id)!, layout, {});
    expect(r.rd!.kStrayPass).toBe(false);
    expect(r.rd!.unanchored).toBe(true);
    expect(r.complete).toBe(false);
  });

  it('a missing dark frame is a reshoot of that group', () => {
    const c = makeSession(layout, truth, {
      seed: 3,
      omit: ['dark_b1_2'],
      only: onlyB1,
    });
    const r = runIntake(c.manifest, (p) => c.images.get(p.id)!, layout, {});
    expect(
      Object.keys(r.reshoot).some((k) => k.startsWith('samples_b1_2/dark')),
    ).toBe(true);
    expect(r.complete).toBe(false);
  });

  it('a very dark coupon reads below the floor, never as a value', () => {
    const t2: SynthTruth = {
      ...truth,
      T: (n) =>
        n.includes('tile 4 mm') ? [0.0005, 0.0005, 0.0005] : truth.T(n),
    };
    const c = makeSession(layout, t2, { seed: 3, only: onlyB1 });
    const r = runIntake(c.manifest, (p) => c.images.get(p.id)!, layout, {});
    const d = r.coupons.find((x) => x.name === 'clear PETG tile 4 mm')!;
    expect(d.backlit!.T.every((v) => v === null)).toBe(true);
  });
});

describe('s3c intake arithmetic', () => {
  it('pooled repeat scatter', () => {
    const a: RGB = [1, 1, 1],
      b: RGB = [1.1, 0.9, 1];
    const sd = pooledRepeatSd([[a, b]]);
    expect(sd[0]).toBeCloseTo(0.1 / Math.SQRT2, 12);
    expect(sd[2]).toBe(0);
    expect(pooledRelativeSd([[a, b]])[0]).toBeCloseTo(
      0.1 / 1.05 / Math.SQRT2,
      12,
    );
    expect(pooledRepeatDE([[a, a]])).toBe(0);
    expect(pooledRepeatDE([])).toBeNaN();
  });

  it('frame 4: ratio, r_W and the grey-card Type B uncertainty', () => {
    const front = {
      win: [0.3, 0.3, 0.3] as RGB,
      W: [0.6, 0.6, 0.6] as RGB,
      K: [0.012, 0.012, 0.012] as RGB,
      grey: [0.2, 0.2, 0.2] as RGB,
    };
    const dark = {
      win: [0.01, 0.01, 0.01] as RGB,
      W: [0.01, 0.01, 0.01] as RGB,
      K: [0.01, 0.01, 0.01] as RGB,
      grey: [0.01, 0.01, 0.01] as RGB,
    };
    const d = diffuserReflectance(front, dark, [0.01, 0.01, 0.01]);
    expect(d.ratio[0]).toBeCloseTo(0.29 / 0.59, 12);
    expect(d.rd[0]).toBeCloseTo((0.29 / 0.59) * 0.85, 12);
    expect(d.kStrayPass).toBe(true);
    // r_W from the grey card: 0.18 * 0.59 / 0.19
    expect(d.rWGrey![0]).toBeCloseTo((0.18 * 0.59) / 0.19, 12);
    expect(d.uRW![0]).toBeCloseTo(
      Math.abs((0.18 * 0.59) / 0.19 - 0.85) / Math.sqrt(3),
      12,
    );
    expect(d.sigmaRd![0]).toBeGreaterThan(0);
    const n = diffuserReflectance(
      { ...front, grey: undefined },
      dark,
      undefined,
    );
    expect(n.unanchored).toBe(true);
    expect(n.sigmaRd).toBeUndefined();
  });

  it('a rehearsal never writes the real path; an incomplete real run does not either', () => {
    expect(REAL_MEASUREMENTS_PATH).toBe(
      'project/test-prints/s3c-job1/measurements.json',
    );
    expect(() =>
      assertWritable({ rehearsal: true, complete: true }, true),
    ).toThrow(/rehearsal/);
    expect(() =>
      assertWritable({ rehearsal: false, complete: false }, true),
    ).toThrow(/incomplete/);
    expect(() =>
      assertWritable({ rehearsal: true, complete: false }, false),
    ).not.toThrow();
    expect(() =>
      assertWritable({ rehearsal: false, complete: true }, true),
    ).not.toThrow();
  });
});
