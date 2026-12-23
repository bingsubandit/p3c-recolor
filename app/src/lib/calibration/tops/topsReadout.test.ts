import { describe, expect, it } from 'vitest';
import geomJson from './topsGeometry.json';
import { DEFAULT_BLACK_BASE, DEFAULT_WHITE_BASE } from '../measure';
import { linToLab, type RGB } from '../../color';
import {
  K_CAPTURES,
  combineCaptures,
  rampWindowIds,
  fitFace,
  amendWindow,
  readCapture,
  readCaptureSuperseded,
  repeatability,
  scoreTops,
  windowCornerU,
  windowQuad,
  wilcoxonOneSided,
  type Capture,
  type UnitPrediction,
  type WindowMeasure,
} from './topsReadout';
import {
  pinWindow,
  unitWindows,
  type FaceKind,
  type TopsGeometry,
} from './topsGeometry';
import {
  clickFace,
  facePoint,
  lookAt,
  projectCam,
  render,
  rng,
  type Paint,
} from './topsSynth';

const full = geomJson as TopsGeometry;
const geom: TopsGeometry = {
  ...full,
  units: full.units.filter((u) => u.piece === 1),
  pins: full.pins.filter((p) => p.piece === 1),
};
const LAT = { K: 0.8, W: 2 }; // pin lateral insets for the renders: the frozen K inset (0.04 mm) cannot hold a 2 px containment margin
const KV = 0.02,
  WV = 0.8;
const colA: RGB = [0.3, 0.12, 0.08],
  colB: RGB = [0.1, 0.35, 0.2],
  colR: RGB = [0.25, 0.2, 0.3];
const expected = (c: RGB): RGB =>
  [0, 1, 2].map(
    (i) =>
      ((c[i] - KV) / (WV - KV)) *
        (DEFAULT_WHITE_BASE[i] - DEFAULT_BLACK_BASE[i]) +
      DEFAULT_BLACK_BASE[i],
  ) as RGB;

const W = 1200,
  H = 650;
// piece 1 spans x 73.5-182.5; centre it
const cam = lookAt([128, 60, 330], [128, 75, 7], [0, 1, 0], 2300, W, H);

function paint(
  extra?: (e: string, f: FaceKind, u: number, v: number) => RGB | undefined,
): Paint {
  return {
    colour: (el, face, u, v) => {
      const x = extra?.(el, face, u, v);
      if (x) return x;
      if (el.includes('K') && !el.includes('U')) return [KV, KV, KV];
      if (el.includes('W') && !el.includes('U')) return [WV, WV, WV];
      if (face === 'top' || face === 'slope20') {
        const un = geom.units.find((q) => q.id === el)!;
        return u < un.uSplit ? colA : colB;
      }
      return colR;
    },
  };
}

function capture(
  id: string,
  gain: number,
  seed: number,
  opts: {
    paintX?: Parameters<typeof paint>[0];
    shift?: Record<string, number>;
    sigma?: number;
  } = {},
): Capture {
  const r = rng(seed);
  const image = render(
    geom,
    cam,
    W,
    H,
    ['top', 'slope20'],
    paint(opts.paintX),
    gain,
    r,
  );
  const clicks: Capture['clicks'] = {};
  for (const e of [...geom.units, ...geom.pins])
    for (const f of ['top', 'slope20'] as FaceKind[])
      clicks[`${e.id}/${f}`] = clickFace(
        cam,
        e.faces[f],
        r,
        opts.sigma ?? 0.3,
        opts.shift?.[`${e.id}/${f}`] ?? 0,
      );
  return { id, view: 'overhead', image, clicks };
}

describe('tops readout on synthetic renders', () => {
  it('recovers the homography and maps the windows onto the true projection', () => {
    const u = geom.units[0];
    const face = u.faces.top;
    const cl = clickFace(cam, face, rng(1), 0.3);
    const fit = fitFace(face.uLen, face.vLen, cl)!;
    for (const w of unitWindows(u, 'top')) {
      const q = windowQuad(fit, w);
      const tru = [
        [w.u0, w.v0],
        [w.u1, w.v0],
        [w.u1, w.v1],
        [w.u0, w.v1],
      ].map(([a, b]) => projectCam(cam, facePoint(face, a, b)));
      q.forEach((p, i) =>
        expect(Math.hypot(p.x - tru[i].x, p.y - tru[i].y)).toBeLessThan(0.6),
      );
    }
    // the window sits 3 mm (about 23 px here) inside the face edge
    const w = unitWindows(u, 'top')[0];
    const q = windowQuad(fit, w);
    expect(
      Math.hypot(q[0].x - fit.mean[0].x, q[0].y - fit.mean[0].y),
    ).toBeGreaterThan(15);
    expect(windowCornerU(fit, w, cl)).toBeGreaterThan(0);
    expect(windowCornerU(fit, w, cl)).toBeLessThan(1);
  });

  it('reads K/W-normalised windows independent of the light gain', () => {
    const caps = [
      capture('a', 0.7, 1),
      capture('b', 1.0, 2),
      capture('c', 0.85, 3),
    ];
    const rd = caps.map((c) => readCapture(geom, c, LAT));
    for (const r of rd) {
      expect(r.reshoot).toEqual({});
      const w = r.windows.find((x) => x.id === 'P1U1/top/A')!;
      const e = expected(colA);
      w.lin!.forEach((v, c) =>
        expect(Math.abs(v / e[c] - 1)).toBeLessThan(0.02),
      );
      const wb = r.windows.find((x) => x.id === 'P1U3/slope20/B')!;
      expected(colB).forEach((e2, c) =>
        expect(Math.abs(wb.lin![c] / e2 - 1)).toBeLessThan(0.02),
      );
    }
    const m = combineCaptures(rampWindowIds(geom), rd);
    expect(m['P1U1/top/A'].ok).toBe(true);
    expect(m['P1U1/top/A'].used).toHaveLength(K_CAPTURES);
  });

  it('SUPERSEDED RULE (freeze text, before AMENDMENT1): the frozen K inset (0.04 mm) cannot meet the 2 px containment margin at this scale', () => {
    const r = readCaptureSuperseded(geom, capture('a', 1, 1));
    const k = r.windows.find((x) => x.id === 'P1K0/top/P')!;
    expect(k.g3!.pass).toBe(false);
    expect(k.g3!.inset).toBeLessThan(2);
    expect(r.reshoot['P1U1/top']).toMatch(/K pin/);
  });

  it('AMENDMENT1: max(transport length, G3 need) lets every face pass with no pin override, at several scales', () => {
    for (const f of [1700, 2300, 3200]) {
      const c2 = lookAt([128, 60, 330], [128, 75, 7], [0, 1, 0], f, W, H);
      const r = (() => {
        const rr = rng(31);
        const image = render(
          geom,
          c2,
          W,
          H,
          ['top', 'slope20'],
          paint(),
          1,
          rr,
        );
        const clicks: Capture['clicks'] = {};
        for (const e of [...geom.units, ...geom.pins])
          for (const fk of ['top', 'slope20'] as FaceKind[])
            clicks[`${e.id}/${fk}`] = clickFace(c2, e.faces[fk], rr, 0.3);
        return readCapture(geom, { id: 'a', view: 'overhead', image, clicks });
      })();
      expect(r.reshoot).toEqual({});
      const k = r.windows.find((x) => x.id === 'P1K0/top/P')!;
      expect(k.g3!.pass).toBe(true);
      expect(k.g3!.inset).toBeGreaterThanOrEqual(k.g3!.need);
    }
  });

  it('AMENDMENT1: the amended window is the design window where the design inset already exceeds the need', () => {
    const cl = clickFace(cam, geom.units[0].faces.top, rng(2), 0.3);
    const fit = fitFace(
      geom.units[0].faces.top.uLen,
      geom.units[0].faces.top.vLen,
      cl,
    )!;
    const w = unitWindows(geom.units[0], 'top')[0];
    expect(amendWindow(fit, w, cl, 4)).toEqual(w);
    const k = pinWindow(geom.pins[0], 'top');
    const a = amendWindow(fit, k, cl, 4)!;
    expect(k.u0).toBeLessThan(0.05);
    expect(a.u0).toBeGreaterThan(k.u0);
  });

  it('AMENDMENT1: a K pin too narrow for its click uncertainty is reshot, not read', () => {
    const r = readCapture(geom, capture('a', 1, 3, { sigma: 4 }));
    const k = r.windows.find((x) => x.id === 'P1K0/top/P')!;
    expect(k.ok).toBe(false);
    expect(k.reasons[0]).toMatch(/narrow/);
    expect(k.raw).toBeUndefined();
    expect(r.reshoot['P1U1/top']).toMatch(/K pin/);
    expect(r.reshoot['P1K0/top']).toMatch(/narrow/);
  });

  it('reshoots a face whose repeated click moved: G3', () => {
    const c = capture('a', 1, 4, { shift: { 'P1U2/top': 40 } });
    const r = readCapture(geom, c, LAT);
    expect(Object.keys(r.reshoot)).toContain('P1U2/top');
    // under AMENDMENT1 a 40 px click disagreement leaves no window width: reshot as narrow (before it, as G3)
    expect(r.reshoot['P1U2/top']).toMatch(/G3|narrow/);
    expect(r.reshoot['P1U1/top']).toBeUndefined();
    const w = r.windows.find((x) => x.id === 'P1U2/top/A')!;
    expect(w.ok).toBe(false);
    expect(w.lin).toBeUndefined();
  });

  it('reshoots a clipped window: G5', () => {
    const c = capture('a', 1, 5, {
      paintX: (el, f) => (el === 'P1U1' && f === 'top' ? [3, 3, 3] : undefined),
    });
    const r = readCapture(geom, c, LAT);
    expect(r.reshoot['P1U1/top']).toMatch(/G4|G5/);
    expect(r.windows.find((x) => x.id === 'P1U1/top/A')!.guards!.g5.pass).toBe(
      false,
    );
  });

  it('reshoots a window with a glare patch: G4', () => {
    const c = capture('a', 1, 6, {
      paintX: (el, f, u, v) =>
        el === 'P1U2' && f === 'top' && u > 4.5 && u < 6 && v > 3 && v < 7
          ? [0.6, 0.6, 0.6]
          : undefined,
    });
    const r = readCapture(geom, c, LAT);
    const w = r.windows.find((x) => x.id === 'P1U2/top/A')!;
    expect(w.guards!.g4.pass).toBe(false);
    expect(r.reshoot['P1U2/top']).toMatch(/G4/);
  });

  it('a glared K pin makes every window it normalises unreadable (no substitute reference)', () => {
    const c = capture('a', 1, 7, {
      paintX: (el, f) =>
        el === 'P1K2' && f === 'top' ? [0.3, 0.3, 0.3] : undefined,
    });
    const r = readCapture(geom, c, LAT);
    // P1K2 is beside units 2 and 3
    expect(r.reshoot['P1U2/top']).toMatch(/reference pins|K pin/);
    expect(r.reshoot['P1U3/top']).toMatch(/reference pins|K pin/);
    expect(r.reshoot['P1U1/top']).toBeUndefined();
    expect(r.windows.find((x) => x.id === 'P1U2/top/A')!.lin).toBeUndefined();
  });

  it('a window needs k passing captures; an attempt that failed stays on record', () => {
    const rd = [
      readCapture(geom, capture('a', 0.9, 11), LAT),
      readCapture(geom, capture('b', 1.0, 12), LAT),
      readCapture(
        geom,
        capture('c', 0.8, 13, { shift: { 'P1U1/top': 40 } }),
        LAT,
      ),
    ];
    const m = combineCaptures(rampWindowIds(geom), rd);
    expect(m['P1U1/top/A'].ok).toBe(false);
    expect(m['P1U1/top/A'].setAside[0].capture).toBe('c');
    expect(m['P1U4/top/A'].ok).toBe(true);
    expect(combineCaptures(rampWindowIds(geom), rd, 2)['P1U1/top/A'].ok).toBe(
      true,
    );
  });

  it('sets aside a glared reading against the other captures (readingZ)', () => {
    const rd = [
      readCapture(geom, capture('a', 0.9, 21), LAT),
      readCapture(geom, capture('b', 1.0, 22), LAT),
      readCapture(geom, capture('c', 0.95, 23), LAT),
      readCapture(
        geom,
        capture('d', 0.92, 24, {
          paintX: (el, f) =>
            el === 'P1U3' && f === 'top' ? [0.5, 0.5, 0.5] : undefined,
        }),
        LAT,
      ),
    ];
    const m = combineCaptures(rampWindowIds(geom), rd, 3);
    expect(m['P1U3/top/A'].setAside.some((s) => s.capture === 'd')).toBe(true);
    expect(m['P1U3/top/A'].ok).toBe(true);
    expect(m['P1U3/top/A'].used).not.toContain('d');
  });
});

describe('scores D1-D3', () => {
  const lab = (c: RGB) => linToLab(expected(c));
  const solid = full.units.filter((u) => !u.thin);
  const mk = (over: (id: string) => RGB | undefined) => {
    const m: Record<string, WindowMeasure> = {};
    for (const u of full.units)
      for (const f of ['top/A', 'top/B', 'wall/AB', 'slope45/AB']) {
        const id = `${u.id}/${f}`;
        const c = over(id) ?? [0.2, 0.2, 0.2];
        const l = expected(c);
        m[id] = { id, ok: true, lin: l, lab: lab(c), used: [], setAside: [] };
      }
    return m;
  };
  const preds = (f: (u: string) => Partial<UnitPrediction>): UnitPrediction[] =>
    solid.map((u) => {
      const g = expected([0.2, 0.2, 0.2]);
      return {
        label: u.label,
        wall_app: g,
        R45_mc: g,
        Rtop_ad: g,
        Rtop_app: g,
        Stop_ad: g,
        ...f(u.id),
      };
    });

  it('repeatability numbers of design section 5', () => {
    const k2 = repeatability(2, 6),
      k3 = repeatability(3, 6);
    expect(k2.sigmaK).toBeCloseTo(1.38, 1);
    expect(k3.sigmaK).toBeCloseTo(1.13, 1);
    expect(k2.pooledMDE).toBeCloseTo(2.9, 1);
    expect(k3.pooledMDE).toBeCloseTo(2.3, 1);
    expect(k2.perTargetMDE).toBeCloseTo(6.9, 0);
    expect(k3.perTargetMDE).toBeCloseTo(5.6, 1);
    expect(Math.abs(k2.singleReadingLimit - 5.5)).toBeLessThan(0.1);
    expect(Math.abs(k3.singleReadingLimit - 4.5)).toBeLessThan(0.1);
    expect(k3.noiseFloor).toBeCloseTo(1.73, 2);
  });
  it('exact one-sided Wilcoxon: six positive gains give 1/64, one negative still passes', () => {
    expect(wilcoxonOneSided([1, 2, 3, 4, 5, 6]).p).toBeCloseTo(1 / 64, 12);
    expect(wilcoxonOneSided([-0.5, 2, 3, 4, 5, 6]).p).toBeLessThanOrEqual(0.05);
    expect(wilcoxonOneSided([-6, 1, 2, 3, 4, 5]).p).toBeGreaterThan(0.05);
  });
  it('D1 passes when B tops match their prediction and sit closer to the wall than A', () => {
    const m = mk((id) => {
      if (id.endsWith('top/A')) return [0.4, 0.1, 0.1];
      return [0.2, 0.2, 0.2];
    });
    const s = scoreTops(
      full,
      m,
      preds(() => ({})),
    );
    expect(s.complete).toBe(true);
    expect(s.d1!.medianError).toBeCloseTo(0, 6);
    expect(s.d1!.accuracyPass).toBe(true);
    expect(s.d1!.p).toBeCloseTo(1 / 64, 12);
    expect(s.d1!.continuityPass).toBe(true);
  });
  it('D1 fails the accuracy gate when predictions are off', () => {
    const m = mk(() => undefined);
    const s = scoreTops(
      full,
      m,
      preds(() => ({ Stop_ad: expected([0.7, 0.1, 0.1]) })),
    );
    expect(s.d1!.accuracyPass).toBe(false);
    expect(s.d1!.continuityPass).toBe(false);
  });
  it('D2: the rule wins ties within the pooled MDE, the engine wins when clearly closer', () => {
    // measured 45 degree face differs from the wall; the engine predicts that difference exactly, the rule says 0
    const m = mk((id) =>
      id.endsWith('slope45/AB') ? [0.5, 0.15, 0.1] : undefined,
    );
    const eng = preds(() => ({ R45_mc: expected([0.5, 0.15, 0.1]) }));
    const s = scoreTops(full, m, eng);
    expect(s.d2!.rule).toBeGreaterThan(s.d2!.engine);
    expect(s.d2!.winner).toBe('engine');
    const same = scoreTops(
      full,
      mk(() => undefined),
      preds(() => ({})),
    );
    expect(same.d2!.tiedWithinMDE).toBe(true);
    expect(same.d2!.winner).toBe('rule');
  });
  it('D3: AD against the 10 degree entry on the half A tops', () => {
    const m = mk((id) => (id.endsWith('top/A') ? [0.3, 0.2, 0.1] : undefined));
    const s = scoreTops(
      full,
      m,
      preds(() => ({ Rtop_ad: expected([0.3, 0.2, 0.1]) })),
    );
    expect(s.d3!.winner).toBe('ad');
    expect(s.d3!.ad).toBeCloseTo(0, 6);
  });
  it('an unreadable window leaves the score incomplete: reshoot, no substitute', () => {
    const m = mk(() => undefined);
    delete m['P1U1/top/B'].lab;
    const s = scoreTops(
      full,
      m,
      preds(() => ({})),
    );
    expect(s.complete).toBe(false);
    expect(s.missing).toEqual(['P1U1/top/B']);
  });
});

describe('per-decision windows (AMENDMENT2, "One unreadable face")', () => {
  const solid = full.units.filter((u) => !u.thin);
  /** varied synthetic values for every window and prediction, so that no score is trivially zero */
  const data = (seed: number) => {
    const r = rng(seed);
    const c = (): RGB => [0.1 + 0.4 * r(), 0.1 + 0.4 * r(), 0.1 + 0.4 * r()];
    const m: Record<string, WindowMeasure> = {};
    for (const u of full.units)
      for (const f of ['top/A', 'top/B', 'wall/AB', 'slope45/AB']) {
        const id = `${u.id}/${f}`;
        const lin = expected(c());
        m[id] = {
          id,
          ok: true,
          lin,
          lab: linToLab(lin),
          used: [],
          setAside: [],
        };
      }
    const preds: UnitPrediction[] = solid.map((u) => ({
      label: u.label,
      wall_app: expected(c()),
      R45_mc: expected(c()),
      Rtop_ad: expected(c()),
      Rtop_app: expected(c()),
      Stop_ad: expected(c()),
    }));
    return { m, preds };
  };
  const without = (m: Record<string, WindowMeasure>, ids: string[]) => {
    const out = { ...m };
    for (const id of ids) delete out[id];
    return out;
  };
  const needs: Record<string, ('d1' | 'd2' | 'd3')[]> = {
    'top/A': ['d1', 'd3'],
    'top/B': ['d1'],
    'wall/AB': ['d1', 'd2'],
    'slope45/AB': ['d2'],
  };

  it('all 24 windows read: the output is that of the code before per-decision scoring, to the last bit', () => {
    for (const [seed, before] of GOLDEN) {
      const { m, preds } = data(seed);
      for (const stopped of [false, true])
        expect(
          JSON.stringify(scoreTops(full, m, preds, K_CAPTURES, stopped)),
        ).toBe(before);
    }
  });

  it('each of the 24 windows missing in turn: exactly the decisions that need it are not scored', () => {
    const { m, preds } = data(1);
    const all = scoreTops(full, m, preds);
    const ids = solid.flatMap((u) =>
      Object.keys(needs).map((w) => `${u.id}/${w}`),
    );
    expect(ids).toHaveLength(24);
    for (const id of ids) {
      const lost = needs[id.slice(id.indexOf('/') + 1)];
      const s = scoreTops(full, without(m, [id]), preds, K_CAPTURES, true);
      expect(s.complete).toBe(false);
      expect(s.missing).toEqual([id]);
      expect(s.notScored).toEqual(
        Object.fromEntries(lost.map((d) => [d, [id]])),
      );
      for (const d of ['d1', 'd2', 'd3'] as const)
        expect(s[d]).toEqual(lost.includes(d) ? undefined : all[d]);
    }
  });

  it('before the reshoots are stopped an incomplete run holds no error and no decision', () => {
    const { m, preds } = data(1);
    const id = `${solid[0].id}/slope45/AB`;
    expect(scoreTops(full, without(m, [id]), preds)).toStrictEqual({
      complete: false,
      missing: [id],
    });
  });

  it('D4 needs both thin-roof windows and never stops a decision', () => {
    const { m, preds } = data(1);
    const thin = full.units.find((u) => u.thin)!;
    const s = scoreTops(
      full,
      without(m, [`${thin.id}/top/B`]),
      preds,
      K_CAPTURES,
      true,
    );
    expect(s.complete).toBe(true);
    expect(s.d4).toBeUndefined();
    const twin = solid.find(
      (u) => u.label === thin.label.replace(' thin', ''),
    )!;
    const t = scoreTops(
      full,
      without(m, [`${twin.id}/top/B`]),
      preds,
      K_CAPTURES,
      true,
    );
    expect(t.d4).toBeUndefined();
    expect(t.d1).toBeUndefined();
    expect(t.d2).toBeDefined();
    expect(t.d3).toBeDefined();
  });
});

/** JSON of `scoreTops` on `data(seed)`, printed by topsReadout.ts at hash 064b5e48 (before per-decision scoring). */
const GOLDEN: [number, string][] = [
  [
    1,
    '{"complete":true,"missing":[],"d1":{"sigmaK":1.1223689732889603,"noiseFloor":1.7320508075688774,"pooledMDE":2.3319657370264792,"perTargetMDE":5.581918373684108,"singleReadingLimit":4.426363913348655,"errors":[46.08956394902411,45.26035618136179,29.87928898603478,7.536436959388119,25.555588578504103,47.00498209194028],"medianError":37.56982258369828,"accuracyPass":false,"gains":[33.91307210806509,4.821629696681181,15.199974484262633,-0.08323459488725149,4.600551914783377,7.349209019690562],"medianGain":6.085419358185872,"p":0.03125,"continuityPass":true,"perTargetClaims":[true,false,true,false,false,true]},"d2":{"rule":24.48274443513985,"engine":14.26063986424666,"winner":"engine","tiedWithinMDE":false},"d3":{"ad":17.451031952169174,"tenDeg":28.25984861670991,"winner":"ad","tiedWithinMDE":false},"d4":7.784058355749104}',
  ],
  [
    2,
    '{"complete":true,"missing":[],"d1":{"sigmaK":1.1223689732889603,"noiseFloor":1.7320508075688774,"pooledMDE":2.3319657370264792,"perTargetMDE":5.581918373684108,"singleReadingLimit":4.426363913348655,"errors":[37.09398580703093,39.16798166268175,29.450328872479904,25.619620265065844,36.461942375965194,24.757512717051473],"medianError":32.95613562422255,"accuracyPass":false,"gains":[-12.327515451573973,-2.8165282163283862,6.307808747094764,40.56284146663532,-4.6023431169382825,0.6249454459264143],"medianGain":-1.095791385200986,"p":0.5,"continuityPass":false,"perTargetClaims":[false,false,true,true,false,false]},"d2":{"rule":25.533943110284596,"engine":8.095540990654596,"winner":"engine","tiedWithinMDE":false},"d3":{"ad":34.94037424095221,"tenDeg":26.803130637648316,"winner":"tenDeg","tiedWithinMDE":false},"d4":24.575631300557113}',
  ],
  [
    3,
    '{"complete":true,"missing":[],"d1":{"sigmaK":1.1223689732889603,"noiseFloor":1.7320508075688774,"pooledMDE":2.3319657370264792,"perTargetMDE":5.581918373684108,"singleReadingLimit":4.426363913348655,"errors":[13.884725112049766,48.248572171721456,9.390368543109346,27.256667070348932,13.668120060959714,8.791380997546078],"medianError":13.77642258650474,"accuracyPass":false,"gains":[-32.804689488446776,-3.4387522290458747,-0.17696778603729157,2.5974734887050914,10.968019139469568,12.125173141443838],"medianGain":1.2102528513339,"p":0.5,"continuityPass":false,"perTargetClaims":[false,false,false,false,true,true]},"d2":{"rule":20.56151781832794,"engine":17.711257972056103,"winner":"engine","tiedWithinMDE":false},"d3":{"ad":22.141722310447474,"tenDeg":32.80053100093,"winner":"ad","tiedWithinMDE":false},"d4":32.50311184945287}',
  ],
];
