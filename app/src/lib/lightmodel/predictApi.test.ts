import { describe, expect, it } from 'vitest';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { engineModel, engineObs, engineRgb, engineChannel } from './engine';
import { bake90, bakeRecipes, ENGINE_PILOT } from './bakeCore';
import {
  CONVENTIONS,
  snapshotFromModel,
  type MaterialSnapshot,
} from './material';
import {
  enumerateRecipes,
  modelFromJson,
  predict as v1Predict,
  type Model,
} from './model';
import { BAKE_TARGET_DE00, mcSdDE00, photonsFor } from './photonBudget';
import {
  isUnsupported,
  CORRECTION_VERSION,
  PHOTON_KNOB,
  liveOptics,
  predict,
  predictCacheKey,
  prepare,
  type PredictRequest,
} from './predictApi';

const prov = {
  kind: 'historical' as const,
  inputs: { hex: '', td: null, tdAssumed: false },
};
const base = modelFromJson(modelJson);
const scaled = (f: (m: Model) => void): Model => {
  const m = modelFromJson(modelJson);
  f(m);
  return m;
};
// five optics sets: the fitted historical CMYKW and four hand-made variants spanning the range
const SETS: Record<string, Model> = {
  generic: base,
  dark: scaled((m) =>
    m.filaments.forEach(
      (f) => (
        (f.mut = f.mut.map((x) => x * 3) as typeof f.mut),
        (f.alb = f.alb.map((x) => x * 0.8) as typeof f.alb)
      ),
    ),
  ),
  saturated: scaled((m) =>
    m.filaments.forEach(
      (f) =>
        (f.alb = f.alb.map((x) => Math.min(0.995, x * 1.1)) as typeof f.alb),
    ),
  ),
  bright: scaled((m) =>
    m.filaments.forEach(
      (f) => (f.mut = f.mut.map((x) => x * 0.5) as typeof f.mut),
    ),
  ),
  td10white: scaled((m) => {
    m.filaments[4].mut = [0.8, 0.8, 0.8];
    m.filaments[4].alb = [0.999, 0.999, 0.999];
  }),
};
const recipes = (() => {
  const all = enumerateRecipes();
  return Array.from(
    { length: 30 },
    (_, i) => all[Math.floor((i * all.length) / 30)],
  );
})();
const proc = (s: MaterialSnapshot) => ({
  version: s.process.version,
  layerMm: s.process.layerMm,
  depthMm: s.process.depthMm,
});
const request = (
  s: MaterialSnapshot,
  r: { comps: number[]; ratios: number[] },
  angle: number,
  over: Partial<PredictRequest> = {},
): PredictRequest => ({
  materials: s,
  recipe: { comps: r.comps, ratios: r.ratios, order: 'slot-ascending-bottom' },
  geometry: { surface: 'wall', angleDeg: angle, process: proc(s) },
  boundary: { backing: 'hollow', interfaces: CONVENTIONS.interface },
  observable: { kind: 'linear-rgb-reflectance' },
  budget: { photons: 1000 },
  seed: 7,
  ...over,
});
const ok = (o: ReturnType<typeof predict>) => {
  if (isUnsupported(o)) throw new Error(o.reason);
  return o;
};

describe('predict parity with the direct calls (1A M1)', () => {
  it('v1-mc equals model.predict, and engine-kernel equals engineRgb, bitwise', () => {
    for (const [name, m] of Object.entries(SETS)) {
      const s = snapshotFromModel(m, prov);
      const m2 = engineModel(m);
      for (const r of recipes)
        for (const a of [90, 60, 30, 10]) {
          const v1 = ok(predict(request(s, r, a, { route: 'v1-mc' })));
          expect(Array.from(v1.value), `${name} ${r.comps} ${a}`).toEqual(
            Array.from(v1Predict(m, r.comps, r.ratios, a, 1000, 7)),
          );
          if (a === 90) {
            const e = ok(predict(request(s, r, a, { route: 'engine-kernel' })));
            const d = engineRgb(m2, engineObs(m2, r.comps, r.ratios), 1000, 7);
            expect(Array.from(e.value), `${name} ${r.comps} engine`).toEqual(
              Array.from(d.value),
            );
            expect(Array.from(e.numericalSd!)).toEqual(
              Array.from(d.variance, Math.sqrt),
            );
            const auto = ok(predict(request(s, r, a)));
            expect(auto.method.route).toBe('engine-kernel');
            expect(Array.from(auto.value)).toEqual(Array.from(e.value));
          } else
            expect(ok(predict(request(s, r, a))).method.route).toBe('v1-mc');
        }
    }
  }, 600000);

  it('the adaptive engine budget equals bake90 (value and photons spent)', () => {
    const s = snapshotFromModel(base, prov);
    const m2 = engineModel(base);
    for (const r of recipes.slice(0, 6)) {
      const cost = { steps: 0, photons: 0 };
      const old = bake90(
        m2,
        r.comps,
        r.ratios,
        { mcTarget: BAKE_TARGET_DE00, maxPhotons: 3000 },
        7,
        cost,
      );
      const n = ok(
        predict(
          request(s, r, 90, {
            route: 'engine-kernel',
            budget: { targetSdDE00: BAKE_TARGET_DE00, maxPhotons: 3000 },
          }),
        ),
      );
      expect(Array.from(n.value)).toEqual(Array.from(old));
      expect(n.cost.photons).toBe(cost.photons);
    }
    expect(ENGINE_PILOT).toBe(1000);
    expect([mcSdDE00, photonsFor].length).toBe(2);
  });

  it('prepare().channel equals the channels of predict, at any photons and seed', () => {
    const s = snapshotFromModel(base, prov);
    for (const r of recipes.slice(0, 5))
      for (const [route, a] of [
        ['v1-mc', 60],
        ['v1-mc', 90],
        ['engine-kernel', 90],
      ] as const) {
        const p = prepare({ ...request(s, r, a, { route }) });
        if (isUnsupported(p)) throw new Error(p.reason);
        for (const seed of [7, 123]) {
          const full = ok(
            predict(
              request(s, r, a, { route, seed, budget: { photons: 500 } }),
            ),
          );
          for (const c of [0, 1, 2] as const)
            expect(p.channel(c, 500, seed).value).toBe(full.value[c]);
        }
      }
    const m2 = engineModel(base);
    const o = engineObs(m2, recipes[3].comps, recipes[3].ratios);
    const p = prepare(request(s, recipes[3], 90, { route: 'engine-kernel' }));
    if (isUnsupported(p)) throw new Error('x');
    expect(p.channel(1, 800, 9)).toEqual(engineChannel(m2, o, 1, 800, 9));
  });

  it('is deterministic, with a key that changes with every input', () => {
    const s = snapshotFromModel(base, prov);
    const r = recipes[7];
    const a = ok(predict(request(s, r, 60)));
    expect(ok(predict(request(s, r, 60)))).toEqual(a);
    const keys = new Set([
      a.cacheKey,
      ok(predict(request(s, r, 30))).cacheKey,
      ok(predict(request(s, r, 60, { seed: 8 }))).cacheKey,
      ok(predict(request(s, r, 60, { budget: { photons: 999 } }))).cacheKey,
      ok(predict(request(s, r, 90, { route: 'v1-mc' }))).cacheKey,
      ok(predict(request(s, r, 90, { route: 'engine-kernel' }))).cacheKey,
      ok(predict(request(s, recipes[8], 60))).cacheKey,
    ]);
    expect(keys.size).toBe(7);
    const s2 = snapshotFromModel(base, { ...prov, kind: 'user-fit' });
    expect(ok(predict(request(s2, r, 60))).cacheKey).toBe(a.cacheKey); // provenance stays out of the key
  });
});

describe('cache key (1A M5)', () => {
  const s = snapshotFromModel(base, prov);
  const r = recipes[7];
  const key = (req: PredictRequest, route = 'v1-mc') =>
    predictCacheKey(req, route);
  it('changes with the snapshot, process version, recipe order, geometry, route and correction version', () => {
    const q = request(s, r, 60);
    const other = snapshotFromModel(
      scaled((m) => (m.filaments[0].mut = [9, 9, 9])),
      prov,
    );
    expect(other.id).not.toBe(s.id);
    const variants: PredictRequest[] = [
      q,
      request(other, r, 60),
      {
        ...q,
        geometry: {
          ...q.geometry,
          process: { ...q.geometry.process, version: 'process-v2' },
        },
      },
      {
        ...q,
        recipe: { ...q.recipe, order: 'slot-descending-bottom' as never },
      },
      { ...q, geometry: { ...q.geometry, angleDeg: 61 } },
      { ...q, geometry: { ...q.geometry, surface: 'top' } },
      { ...q, boundary: { ...q.boundary, backing: 'black' } },
      { ...q, correctionVersion: 'corr-2' },
      { ...q, seed: 8 },
    ];
    const keys = variants.map((v) => key(v));
    expect(new Set(keys).size).toBe(variants.length);
    expect(key(q, 'engine-kernel')).not.toBe(key(q, 'v1-mc'));
    expect(key({ ...q, correctionVersion: CORRECTION_VERSION })).toBe(key(q));
  });
  it('two runs with the same key return identical values', () => {
    for (const route of ['v1-mc', 'engine-kernel'] as const) {
      const q = request(s, r, 90, { route });
      const a = ok(predict(q));
      const b = ok(predict({ ...q }));
      expect(b.cacheKey).toBe(a.cacheKey);
      expect(Array.from(b.value)).toEqual(Array.from(a.value));
    }
  });
  it('records the photon knob each route uses', () => {
    const v1 = ok(predict(request(s, r, 90, { route: 'v1-mc' })));
    const en = ok(predict(request(s, r, 90, { route: 'engine-kernel' })));
    expect(v1.method.settings.photonKnob).toBe(PHOTON_KNOB['v1-mc']);
    expect(en.method.settings.photonKnob).toBe(PHOTON_KNOB['engine-kernel']);
  });
});

describe('live optics (1A M3)', () => {
  it('prepare with live optics follows in-place edits and never touches the snapshot', () => {
    const s = snapshotFromModel(base, prov);
    const live = liveOptics(s);
    const q = request(s, recipes[3], 90, { route: 'engine-kernel' });
    const p = prepare(q, live);
    if (isUnsupported(p)) throw new Error('x');
    const before = p.channel(0, 600, 3).value;
    live.setEngine(
      3,
      0,
      base.filaments[3].mut[0] * 2,
      base.filaments[3].alb[0],
    );
    expect(p.channel(0, 600, 3).value).not.toBe(before);
    expect(s.materials[3].muT[0]).toBe(base.filaments[3].mut[0]);
    // the shared (no live) preparation still sees the snapshot's optics
    const fresh = prepare(q);
    if (isUnsupported(fresh)) throw new Error('x');
    expect(fresh.channel(0, 600, 3).value).toBe(before);
  });
});

describe('unsupported geometries are explicit', () => {
  const s = snapshotFromModel(base, prov);
  const mixed = { comps: [0, 3], ratios: [0.6, 0.4] };
  const reason = (o: ReturnType<typeof predict>) =>
    isUnsupported(o) ? o.reason : 'SUPPORTED';
  it('top, slope and transparent surfaces', () => {
    for (const surface of ['top', 'slope', 'transparent-slab'] as const) {
      const r = predict({
        ...request(s, mixed, 90),
        geometry: { surface, angleDeg: 90, process: proc(s) },
      });
      expect(reason(r)).toMatch(/no uniform-slab substitute/);
    }
  });
  it('other backings, observables, routes, angles, process, interfaces', () => {
    for (const backing of ['mirror', 'black', 'white'] as const)
      expect(
        reason(
          predict({
            ...request(s, mixed, 90),
            boundary: { backing, interfaces: CONVENTIONS.interface },
          }),
        ),
      ).toMatch(/backing/);
    expect(
      reason(
        predict(
          request(s, mixed, 90, {
            observable: { kind: 'linear-rgb-transmittance' },
          }),
        ),
      ),
    ).toMatch(/observable/);
    expect(
      reason(predict(request(s, mixed, 60, { route: 'engine-kernel' }))),
    ).toMatch(/90 degrees only/);
    expect(
      reason(predict(request(s, mixed, 60, { route: 'ad' as never }))),
    ).toMatch(/not available/);
    expect(reason(predict(request(s, mixed, 0)))).toMatch(/angle/);
    expect(
      reason(
        predict(
          request(s, mixed, 60, {
            budget: { targetSdDE00: 1 },
            route: 'v1-mc',
          }),
        ),
      ),
    ).toMatch(/fixed photon/);
    expect(
      reason(
        predict({
          ...request(s, mixed, 90),
          geometry: {
            surface: 'wall',
            angleDeg: 90,
            process: { ...proc(s), layerMm: 0.1 },
          },
        }),
      ),
    ).toMatch(/process geometry/);
    expect(
      reason(
        predict({
          ...request(s, mixed, 90),
          boundary: { backing: 'hollow', interfaces: 'other' },
        }),
      ),
    ).toMatch(/interface/);
    expect(
      reason(predict(request(s, { comps: [9], ratios: [1] }, 90))),
    ).toMatch(/index/);
    expect(
      isUnsupported(
        prepare({
          ...request(s, mixed, 90),
          geometry: { surface: 'top', angleDeg: 90, process: proc(s) },
        }),
      ),
    ).toBe(true);
  });
});

describe('bakeRecipes through predict is unchanged (1A M2)', () => {
  const specs = recipes.slice(0, 12);
  const old = (
    m: Model,
    angles: number[],
    photons: number,
    e90?: { photons?: number; mcTarget?: number; maxPhotons?: number },
  ) => {
    const m2 = e90 ? engineModel(m) : undefined;
    const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
    return specs.map(({ comps, ratios }) =>
      angles.map((a) =>
        (m2 && a === 90
          ? Array.from(bake90(m2, comps, ratios, e90!, 7))
          : v1Predict(m, comps, ratios, a, photons, 7)
        ).map(r5),
      ),
    );
  };
  it('v1 bake, fixed engine bake and adaptive engine bake equal the former direct calls', () => {
    for (const [angles, e90] of [
      [[90, 60, 30, 10], undefined],
      [[90, 60, 30, 10], { photons: 700 }],
      [[90, 60], { mcTarget: BAKE_TARGET_DE00, maxPhotons: 2500 }],
    ] as const) {
      const got = bakeRecipes(base, specs, {
        photons: 600,
        angles: [...angles],
        engine90: e90 && { ...e90 },
      }).map((r) => r.lin);
      expect(got).toEqual(old(base, [...angles], 600, e90 && { ...e90 }));
    }
  }, 300000);
});

describe('recipeBasis sliced (stage 2 S2)', () => {
  const s = snapshotFromModel(base, prov);
  const rs = recipes.slice(0, 4);
  it('with sliced equal to intended, predictions and keys are identical on both routes', () => {
    for (const r of rs)
      for (const [route, a] of [
        ['v1-mc', 60],
        ['engine-kernel', 90],
      ] as const) {
        const plain = request(s, r, a, { route });
        const sliced = request(s, r, a, { route, recipeBasis: 'sliced' });
        sliced.recipe = { ...sliced.recipe, sliced: { ...r } };
        const x = ok(predict(plain));
        const y = ok(predict(sliced));
        expect(Array.from(y.value), `${r.comps} ${route}`).toEqual(
          Array.from(x.value),
        );
        expect(y.cacheKey).toBe(x.cacheKey);
        expect(y.method.settings.recipeBasis).toBe('sliced');
        expect(x.method.settings.recipeBasis).toBeUndefined();
      }
  }, 300000);
  it('predicts the sliced composition when it differs, and ignores it for the intended basis', () => {
    const r = { comps: [0, 3], ratios: [0.85, 0.15] };
    const sl = { comps: [0, 3], ratios: [0.75, 0.25] };
    const withSl = request(s, r, 90, { recipeBasis: 'sliced' });
    withSl.recipe = { ...withSl.recipe, sliced: sl };
    const intended = request(s, r, 90);
    const ignored = request(s, r, 90);
    ignored.recipe = { ...ignored.recipe, sliced: sl };
    const direct = ok(predict(request(s, sl, 90)));
    expect(Array.from(ok(predict(withSl)).value)).toEqual(
      Array.from(direct.value),
    );
    expect(Array.from(ok(predict(withSl)).value)).not.toEqual(
      Array.from(ok(predict(intended)).value),
    );
    expect(Array.from(ok(predict(ignored)).value)).toEqual(
      Array.from(ok(predict(intended)).value),
    );
    expect(predictCacheKey(ignored, 'engine-kernel')).toBe(
      predictCacheKey(intended, 'engine-kernel'),
    );
  });
  it('is unsupported when the sliced recipe is absent or does not index the materials', () => {
    const r = { comps: [0, 3], ratios: [0.85, 0.15] };
    const none = ok0(predict(request(s, r, 90, { recipeBasis: 'sliced' })));
    expect(none).toMatch(/recipe\.sliced is absent/);
    const bad = request(s, r, 90, { recipeBasis: 'sliced' });
    bad.recipe = { ...bad.recipe, sliced: { comps: [99], ratios: [1] } };
    expect(ok0(predict(bad))).toMatch(/do not index/);
  });
});
const ok0 = (o: ReturnType<typeof predict>) => {
  if (!isUnsupported(o)) throw new Error('expected unsupported');
  return o.reason;
};
