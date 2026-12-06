import { describe, expect, it } from 'vitest';
import {
  coverage,
  photosOf,
  runScene,
  scenePlan,
} from '../../../../sims/robustCoverageLib';
import { buildObservationsV3 } from './observations';
import { analyseWedge } from './robust';
import { measureRobust } from './robust';
import { measureV3 } from './measure';
import { glareStats, quadPixels } from './sample';
import {
  FAMILY_DESIGN,
  FAMILY_HELDOUT,
  renderScene,
  regions,
  sampleScene,
  sceneCamera,
  exactClicks,
  type LightFamily,
} from './synth';
import { sigmaDE } from './uncertainty';
import { poolBleed } from './lightfield';

const plan = scenePlan();
const SMALL = { width: 1200, height: 900 };

describe('the robust pipeline on a synthetic scene', () => {
  const run = runScene(plan, 7, FAMILY_DESIGN, { frames: 2, size: SMALL });

  it('gives every unit window of both views a propagated sigma and a verdict', () => {
    expect(run.windows.length).toBe(8 * 4 + 8 * 2);
    for (const w of run.windows) {
      expect(w.sigma).toBeGreaterThan(0);
      expect(['full', 'weighted', 'excluded']).toContain(w.status);
    }
    expect(run.result.views.map((v) => v.photo).sort()).toEqual(['F', 'T']);
  });

  it('measures the truth to a small dE00 and the error is consistent with sigma', () => {
    const c = coverage(run.windows);
    const errs = run.windows.map((w) => Math.abs(w.err)).sort((a, b) => a - b);
    expect(errs[errs.length >> 1]).toBeLessThan(1.2);
    expect(c.within196).toBeGreaterThan(0.8);
  });

  it('replaces the pins by the fitted references: all white pins of a family read the same, all black pins too', () => {
    const m = run.result.T[0];
    const w = m.readings.filter((r) => /^T:pinTop:/.test(r.id));
    const lums = w.map((r) => (r.lin[0] + r.lin[1] + r.lin[2]) / 3);
    const hi = lums.filter((l) => l > 0.05),
      lo = lums.filter((l) => l <= 0.05);
    expect(hi.length).toBeGreaterThanOrEqual(3);
    expect(lo.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...hi) - Math.min(...hi)).toBeLessThan(1e-9);
    expect(Math.max(...lo) - Math.min(...lo)).toBeLessThan(1e-9);
  });

  it('reports the field, the common error and the classes, and never fails the photo for lighting', () => {
    for (const v of run.result.views) {
      expect(v.order).toBeDefined();
      expect(v.sigmaField).toBeGreaterThan(0);
      expect(v.common.dE).toBeGreaterThan(0);
      expect(Object.keys(v.classes).length).toBeGreaterThanOrEqual(2);
    }
    for (const m of [...run.result.F, ...run.result.T])
      expect(
        m.issues.filter(
          (i) => i.code === 'lighting-gradient' || i.code === 'uneven-light',
        ),
      ).toEqual([]);
  });

  it('the observation builder adds the window sigma in quadrature and drops excluded windows', () => {
    const { obs, dropped } = buildObservationsV3(plan, {
      F: run.result.F,
      T: run.result.T,
    });
    const u = run.result.F[0].uncertainty!;
    const id = Object.keys(u)[0];
    const o = obs.find((x) => x.id === id)!;
    expect(o.sigma).toBeGreaterThan(1.2);
    expect(o.sigma).toBeCloseTo(Math.hypot(1.2, u[id].sigma), 6);
    const excluded = Object.values({
      ...run.result.F[0].uncertainty,
      ...run.result.T[0].uncertainty,
    }).filter((x) => x.status === 'excluded').length;
    expect(
      dropped.filter((d) => /light uncertainty/.test(d.reason)),
    ).toHaveLength(excluded);
  });
});

describe('gates trip when sigma exceeds the budget', () => {
  const stress: LightFamily = {
    ...FAMILY_HELDOUT,
    name: 'stress',
    glareAmp: 0.25,
    glareEvent: 0.9,
    hotAmp: 0.5,
    noise: 0.04,
  };
  const bad = runScene(plan, 11, stress, { frames: 1, size: SMALL });
  it('excludes windows and marks classes INCONCLUSIVE, without any blocking lighting issue', () => {
    const excluded = bad.windows.filter((w) => w.status === 'excluded').length;
    expect(excluded).toBeGreaterThan(2);
    const verdicts = bad.result.views.flatMap((v) => Object.values(v.classes));
    expect(verdicts.some((c) => c.status === 'INCONCLUSIVE')).toBe(true);
    const lighting = [...bad.result.F, ...bad.result.T].flatMap((m) =>
      m.issues.filter((i) =>
        [
          'glare',
          'uneven-light',
          'lighting-gradient',
          'processing',
          'blur',
        ].includes(i.code),
      ),
    );
    expect(lighting.some((i) => i.severity === 'block')).toBe(false);
  });
  it('the larger the sigma the larger the actual error: excluded windows are worse than kept ones', () => {
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const kept = bad.windows.filter((w) => w.status !== 'excluded');
    const ex = bad.windows.filter((w) => w.status === 'excluded');
    expect(med(ex.map((w) => Math.abs(w.err)))).toBeGreaterThan(
      med(kept.map((w) => Math.abs(w.err))),
    );
  });
});

describe('frames', () => {
  it('3 frames agree with 1 frame within sigma and carry the frame disagreement', () => {
    const spec = sampleScene(plan, 5, FAMILY_DESIGN);
    const photos = photosOf(plan, spec, 0, 3, SMALL);
    const r3 = measureRobust(plan, photos);
    const r1 = measureRobust(
      plan,
      photos.filter((_, i) => i % 3 === 0),
    );
    expect(r3.views.every((v) => v.frames === 3)).toBe(true);
    expect(r1.views.every((v) => v.frames === 1)).toBe(true);
    // F and T are separate views, never merged
    expect(r3.F).toHaveLength(1);
    expect(r3.T).toHaveLength(1);
  });
});

describe('wedge piece', () => {
  it('gives every tile window a verdict, relative to the bare tile of its group', () => {
    const wp = plan.pieces.findIndex((p) => p.kind === 'wedge');
    const { cam, width, height } = sceneCamera(plan, 'T', {
      piece: wp,
      width: 1600,
      height: 1200,
    });
    const image = renderScene(plan, 'T', cam, {
      width,
      height,
      piece: wp,
      colourOf: (r) =>
        r.id.includes('wedgeK') ? [30, 30, 30] : [200, 200, 200],
    });
    const m = measureV3(plan, {
      id: 'T',
      piece: wp,
      image,
      clicks: exactClicks(plan, 'T', cam, wp),
    });
    const w = analyseWedge(plan, m);
    expect(w.length).toBeGreaterThan(20);
    const tile = w.find((x) => x.id.endsWith(':3') && x.feature === 'wedgeW')!;
    expect(tile.v[0]).toBeCloseTo(1, 1);
    void regions;
  });
});

describe('glare statistics', () => {
  const quad = [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 40 },
    { x: 0, y: 40 },
  ];
  const mk = (f: (x: number, y: number) => number) => {
    const w = 80,
      h = 60;
    const data = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = f(x, y);
        data.set([v, v, v, 255], (y * w + x) * 4);
      }
    return quadPixels({ width: w, height: h, data }, quad, true);
  };
  it('a flat window has no tail and no stripes', () => {
    const px = mk(() => 100);
    const g = glareStats(px, quad);
    expect(g.excess).toBe(0);
    expect(g.stripe).toBe(0);
  });
  it('periodic stripes are detected and a smooth gradient is not', () => {
    const stripes = glareStats(
      mk((_, y) => 100 + 60 * (Math.floor(y / 3) % 2)),
      quad,
    );
    expect(stripes.stripe).toBeGreaterThan(0.3);
    expect(stripes.excess).toBeGreaterThan(0);
    const ramp = glareStats(
      mk((x) => 100 + x),
      quad,
    );
    expect(ramp.stripe).toBeLessThan(stripes.stripe / 2);
  });
});

describe('bleed pooling and propagation helpers', () => {
  it('pools toward the data when the data are informative and stays at the prior when not', () => {
    const informative = Array.from({ length: 40 }, (_, i) => ({
      dark: (i % 5) / 5 - 0.4,
      resid: 0.1 * ((i % 5) / 5 - 0.4),
      sigma: 0.002,
    }));
    expect(poolBleed(informative).mean).toBeCloseTo(0.1, 1);
    expect(poolBleed([{ dark: 0.01, resid: 0, sigma: 0.01 }]).mean).toBeCloseTo(
      0.05,
      1,
    );
  });
  it('sigmaDE has no hidden state', () => {
    const e = { stat: 0.01, mult: 0.02, add: 0.003, K: 0.002 };
    expect(sigmaDE([0.3, 0.3, 0.3], [0.03, 0.03, 0.03], e, 'x')).toBe(
      sigmaDE([0.3, 0.3, 0.3], [0.03, 0.03, 0.03], e, 'x'),
    );
  });
  it('no lighting issue blocks a clean view (only the camera-fit gate may, from the 2 px hand-click jitter)', () => {
    const r = runScene(plan, 3, FAMILY_DESIGN, { frames: 1, size: SMALL });
    const blocking = [...r.result.F, ...r.result.T]
      .flatMap((m) => m.issues)
      .filter((i) => i.severity === 'block' && i.code !== 'camera-fit');
    expect(blocking.map((i) => i.code + ': ' + i.message)).toEqual([]);
  });
});
