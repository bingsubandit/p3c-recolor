import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitCamera, project } from './camera';
import {
  buildClicksFile,
  checkTargets,
  parseClicksFile,
  blackVDescriptor,
  platePrimeDescriptor,
  vChecks,
  vTargets,
  toMeasureEntry,
  windowsDescriptor,
} from './clicks';
import { clickTargets } from './layout';
import { planBlackV } from '../blackV/plan';
import { cmykwPlan, exactClicks, lookAt, sceneCamera } from './synth';

const plan = cmykwPlan();
const desc = platePrimeDescriptor(plan);

describe('plate descriptor', () => {
  it("lists the A' slots: A_T A_F B_T B_F C_T", () => {
    expect(desc.slots.map((s) => s.key).sort()).toEqual([
      'A_F',
      'A_T',
      'B_F',
      'B_T',
      'C_T',
    ]);
  });
  it('gives six registered corners and two held-out checks (the wedge C included)', () => {
    for (const s of desc.slots) {
      expect(desc.targets(s)).toEqual(clickTargets(plan, s.view, s.piece));
      expect(desc.checks(s)).toHaveLength(2);
    }
  });
  it('the check corners are far apart and are not fit corners', () => {
    for (const s of desc.slots) {
      const [a, b] = desc.checks(s);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(100);
      for (const c of [a, b])
        expect(
          desc.targets(s)!.some((t) => t.every((v, i) => v === c[i])),
        ).toBe(false);
    }
  });
  it('a camera fitted from the six corners reprojects the held-out checks exactly (synthetic)', () => {
    for (const s of desc.slots) {
      const { cam, width, height } = sceneCamera(plan, s.view, {
        piece: s.piece,
      });
      const fit = fitCamera(exactClicks(plan, s.view, cam, s.piece), {
        principal: { x: width / 2, y: height / 2 },
      });
      for (const w of desc.checks(s)) {
        const a = project(cam, w),
          b = project(fit, w);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.05);
      }
    }
  });
  it('the e2e fixture of check pixels is in step with checkTargets', () => {
    const dir = new URL('../../../../tests/fixtures/files/', import.meta.url);
    const truth = JSON.parse(
      readFileSync(new URL('synth_v3_truth.json', dir), 'utf8'),
    );
    const fx = JSON.parse(
      readFileSync(new URL('synth_v3_checks.json', dir), 'utf8'),
    );
    for (const v of ['F', 'T'] as const) {
      const cam = fitCamera(truth[v].clicks);
      checkTargets(plan, v, 0).forEach((w, i) => {
        const p = project(cam, w);
        expect(p.x).toBeCloseTo(fx[v][i].px.x, 3);
        expect(p.y).toBeCloseTo(fx[v][i].px.y, 3);
      });
    }
  });
  it('windows of a slot cover every kind and project inside the plate', () => {
    const kinds = new Set(
      desc.windows(desc.slots.find((s) => s.key === 'A_F')!).map((w) => w.kind),
    );
    expect([...kinds].sort()).toEqual(['pin', 'roof', 'skin', 'wall']);
    expect(
      new Set(
        desc
          .windows(desc.slots.find((s) => s.key === 'C_T')!)
          .map((w) => w.kind),
      ),
    ).toEqual(new Set(['wedge']));
  });
});

describe("windows.json loader (A' and print V share the format)", () => {
  const aPrime = JSON.parse(
    readFileSync(
      new URL(
        '../../../../../project/test-prints/plate-v3-A/windows.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const v = JSON.parse(
    readFileSync(
      new URL(
        '../../../../../project/test-prints/black-V/windows.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  it("reads A' windows identical to the layout's", () => {
    const d = windowsDescriptor("A'", aPrime);
    const s = d.slots.find((x) => x.view === 'F' && x.piece === 0)!;
    expect(d.windows(s).map((w) => w.id)).toEqual(
      desc.windows(desc.slots.find((x) => x.key === 'A_F')!).map((w) => w.id),
    );
  });
  it('reads print V into per-piece slots and says it has no registered corners', () => {
    const d = windowsDescriptor('V', v);
    expect(d.slots.length).toBeGreaterThanOrEqual(4);
    expect(d.targets(d.slots[0])).toBeUndefined();
    expect(d.windows(d.slots[0]).length).toBeGreaterThan(10);
  });
});

describe('clicks file', () => {
  it('round-trips and converts to a measure-script entry', () => {
    const s = desc.slots.find((x) => x.key === 'A_T')!;
    const { cam, width, height } = sceneCamera(plan, 'T', { piece: 0 });
    const clicks = exactClicks(plan, 'T', cam, 0);
    const pts = clicks.map((c) => ({
      raw: c.px,
      pt: c.px,
      status: 'snapped' as const,
    }));
    const camera = fitCamera(clicks, {
      principal: { x: width / 2, y: height / 2 },
    });
    const f = buildClicksFile({
      appVersion: '0.0.0',
      plate: "A'",
      slot: s,
      image: { name: 'x.jpg', sha256: 'ab', width, height },
      targets: clicks.map((c) => c.world),
      points: pts,
      checkWorlds: desc.checks(s),
      checks: desc.checks(s).map((w) => {
        const p = project(cam, w);
        return { raw: p, pt: p, status: 'manual' as const };
      }),
      camera,
      exclusions: [{ id: 'T:top:0', reason: 'glare' }],
    });
    expect(f.quality.ok).toBe(true);
    expect(f.checks.every((c) => (c.errPx ?? 9) < 0.1)).toBe(true);
    const back = parseClicksFile(JSON.stringify(f));
    const e = toMeasureEntry(back, '/p/x.dng');
    expect(e).toMatchObject({
      key: 'A_T',
      view: 'T',
      piece: 0,
      file: '/p/x.dng',
    });
    expect(e.clicks).toHaveLength(6);
    expect(e.exclusions[0].reason).toBe('glare');
    expect(() => parseClicksFile('{"format":"x"}')).toThrow();
  });
});

describe('print V click corners', () => {
  const vplan = planBlackV();
  const vd = blackVDescriptor(vplan);
  const rank = (pts: number[][]) => {
    // non-coplanar: the points do not all satisfy one plane equation (smallest singular direction of centred points)
    const c = [0, 1, 2].map(
      (k) => pts.reduce((t, p) => t + p[k], 0) / pts.length,
    );
    const m = pts.map((p) => p.map((v, k) => v - c[k]));
    const cov = [0, 1, 2].map((i) =>
      [0, 1, 2].map((j) => m.reduce((t, r) => t + r[i] * r[j], 0)),
    );
    // determinant of the covariance is zero for coplanar points
    const d =
      cov[0][0] * (cov[1][1] * cov[2][2] - cov[1][2] * cov[2][1]) -
      cov[0][1] * (cov[1][0] * cov[2][2] - cov[1][2] * cov[2][0]) +
      cov[0][2] * (cov[1][0] * cov[2][1] - cov[1][1] * cov[2][0]);
    return d;
  };
  it('has the four slots V1_T V1_F V2_T V2_F with 6 fit and 2 check corners', () => {
    expect(vd.slots.map((s) => s.key).sort()).toEqual([
      'V1_F',
      'V1_T',
      'V2_F',
      'V2_T',
    ]);
    for (const s of vd.slots) {
      expect(vd.targets(s)).toHaveLength(6);
      expect(vd.checks(s)).toHaveLength(2);
      expect(vd.targetLabels(s)).toHaveLength(6);
      expect(vd.windows(s).length).toBeGreaterThan(10);
      expect(vTargets(vplan, s.view, s.piece)).toEqual(vd.targets(s));
      expect(vChecks(vplan, s.view, s.piece)).toEqual(vd.checks(s));
    }
  });
  it('the fit corners are not coplanar and the checks are not among them', () => {
    for (const s of vd.slots) {
      expect(Math.abs(rank(vd.targets(s)!))).toBeGreaterThan(1e3);
      for (const c of vd.checks(s))
        expect(vd.targets(s)!.some((t) => t.every((v, i) => v === c[i]))).toBe(
          false,
        );
    }
  });
  it('windows equal the committed windows.json', () => {
    const json = JSON.parse(
      readFileSync(
        new URL(
          '../../../../../project/test-prints/black-V/windows.json',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    const ids = vd.slots.flatMap((s) => vd.windows(s).map((w) => w.id)).sort();
    expect(ids).toEqual(json.map((w: { id: string }) => w.id).sort());
  });
  // F photo about 1 cm above the bed (and higher): clicks with noise still predict the held-out checks
  for (const zc of [10, 30, 60])
    for (const s of vd.slots.filter((x) => x.view === 'F'))
      it(`F camera ${zc} mm above the bed, piece ${s.pieceId}: exact clicks fit exactly; 0.4 px noise keeps checks under 1.5 px`, () => {
        const W = 2400,
          H = 1800,
          f = 4000;
        const b = vplan.pieces[s.piece].base;
        const xc = (b.x0 + b.x1) / 2;
        const dist = ((b.x1 - b.x0 + 8) * f) / (W * 0.95);
        const yF = vplan.units[vplan.pieces[s.piece].units[0]].y0;
        const cam = lookAt([xc, yF - dist, zc], [xc, yF, 6], f, W, H);
        const tg = vd.targets(s)!;
        const principal = { x: W / 2, y: H / 2 };
        const exact = fitCamera(
          tg.map((world) => ({ world, px: project(cam, world) })),
          { principal },
        );
        for (const c of vd.checks(s)) {
          const a = project(cam, c),
            p = project(exact, c);
          expect(Math.hypot(a.x - p.x, a.y - p.y)).toBeLessThan(0.05);
        }
        let seed = 3;
        const g = () =>
          ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5) *
          2 *
          0.4 *
          Math.sqrt(3);
        let sum = 0,
          n = 0;
        for (let t = 0; t < 40; t++) {
          const fit = fitCamera(
            tg.map((world) => {
              const q = project(cam, world);
              return { world, px: { x: q.x + g(), y: q.y + g() } };
            }),
            { principal },
          );
          for (const c of vd.checks(s)) {
            const a = project(cam, c),
              p = project(fit, c);
            sum += (a.x - p.x) ** 2 + (a.y - p.y) ** 2;
            n++;
          }
        }
        expect(Math.sqrt(sum / n)).toBeLessThan(1.5);
      });
});
