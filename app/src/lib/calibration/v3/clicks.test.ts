import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitCamera, project } from './camera';
import {
  buildClicksFile,
  type MarkedPoint,
  checkTargets,
  fitTargets,
  parseClicksFile,
  blackVDescriptor,
  blackVRescueDescriptor,
  fitVFSchemes,
  vFAboveChecks,
  vFAboveTargets,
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
const v1 = platePrimeDescriptor(plan, 'v1');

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
      expect(desc.targets(s)).toEqual(fitTargets(plan, s.view, s.piece, 'v2'));
      expect(v1.targets(s)).toEqual(clickTargets(plan, s.view, s.piece));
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
      checkTargets(plan, v, 0, 'v1').forEach((w, i) => {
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

describe("plate v3 A' click scheme v2 (T views of the row pieces)", () => {
  it('keeps v1 selectable and the F views and wedge identical in both schemes', () => {
    expect(v1.scheme).toBe('v1');
    expect(desc.scheme).toBe('v2');
    for (const s of desc.slots) {
      if (s.view === 'T' && s.pieceId !== 'C') {
        expect(desc.targets(s)).not.toEqual(v1.targets(s));
        expect(desc.checks(s)).not.toEqual(v1.checks(s));
      } else {
        expect(desc.targets(s)).toEqual(v1.targets(s));
        expect(desc.checks(s)).toEqual(v1.checks(s));
      }
    }
  });
  it('v2 checks are the two back base corners; fit has 2 base corners and 4 pin tops', () => {
    for (const s of desc.slots.filter(
      (x) => x.view === 'T' && x.pieceId !== 'C',
    )) {
      const b = plan.pieces[s.piece].base;
      expect(desc.checks(s)).toEqual([
        [b.x0, b.y1, 1],
        [b.x1, b.y1, 1],
      ]);
      const fit = desc.targets(s)!;
      expect(fit.filter((p) => p[2] === 1)).toHaveLength(2);
      expect(fit.filter((p) => p[2] === plan.geometry.zTop)).toHaveLength(4);
    }
  });
  it('is well conditioned: window RMS and check RMS under click noise (0.4 px base, 1.5 px hand-clicked pin tops)', () => {
    let seed = 9;
    const g = () =>
      ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5) *
      2 *
      Math.sqrt(3);
    for (const s of desc.slots.filter(
      (x) => x.view === 'T' && x.pieceId !== 'C',
    )) {
      const { cam, width, height } = sceneCamera(plan, 'T', { piece: s.piece });
      const fit = desc.targets(s)!;
      const wins = desc.windows(s).flatMap((w) => w.corners3d);
      let cs = 0,
        ws = 0,
        cn = 0,
        wn = 0;
      for (let t = 0; t < 30; t++) {
        const cam2 = fitCamera(
          fit.map((world) => {
            const q = project(cam, world);
            const sd = world[2] === 1 ? 0.4 : 1.5;
            return { world, px: { x: q.x + sd * g(), y: q.y + sd * g() } };
          }),
          { principal: { x: width / 2, y: height / 2 } },
        );
        for (const c of desc.checks(s)) {
          const a = project(cam, c),
            b = project(cam2, c);
          cs += (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
          cn++;
        }
        for (const w of wins) {
          const a = project(cam, w),
            b = project(cam2, w);
          ws += (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
          wn++;
        }
      }
      expect(Math.sqrt(cs / cn)).toBeLessThan(1.5);
      expect(Math.sqrt(ws / wn)).toBeLessThan(1.5);
    }
  });
  it('exports carry the scheme; old exports without one are v1; the entry carries the worlds', () => {
    const s = desc.slots.find((x) => x.key === 'A_T')!;
    const { cam, width, height } = sceneCamera(plan, 'T', { piece: 0 });
    const tg = desc.targets(s)!;
    const pts = tg.map((w) => {
      const p = project(cam, w);
      return { raw: p, pt: p, status: 'snapped' as const };
    });
    const camera = fitCamera(
      tg.map((world, i) => ({ world, px: pts[i].pt })),
      { principal: { x: width / 2, y: height / 2 } },
    );
    const f = buildClicksFile({
      appVersion: '0.0.0',
      plate: "A'",
      scheme: 'v2',
      slot: s,
      image: { name: 'x', sha256: 'ab', width, height },
      targets: tg,
      points: pts,
      checkWorlds: [],
      checks: [],
      camera,
      exclusions: [],
    });
    expect(f.scheme).toBe('v2');
    const e = toMeasureEntry(parseClicksFile(JSON.stringify(f)));
    expect(e.scheme).toBe('v2');
    expect(e.worlds).toEqual(tg);
    const old = parseClicksFile(JSON.stringify({ ...f, scheme: undefined }));
    expect(toMeasureEntry(old).scheme).toBe('v1');
  });
});

describe('print V F rescue: camera above or below the pin tops', () => {
  const vplan = planBlackV();
  const W = 2400,
    H = 1800,
    f = 4000;
  const image = { width: W, height: H };
  const rd = blackVRescueDescriptor(vplan);
  const camFor = (piece: number, elevDeg: number | null) => {
    const b = vplan.pieces[piece].base;
    const xc = (b.x0 + b.x1) / 2;
    const dist = ((b.x1 - b.x0 + 8) * f) / (W * 0.95);
    const yF = vplan.units[vplan.pieces[piece].units[0]].y0;
    const el = elevDeg === null ? 0 : (elevDeg * Math.PI) / 180;
    // null: a camera 5 mm above the bed, below the pin tops (z = 11)
    const pos: [number, number, number] =
      elevDeg === null
        ? [xc, yF - dist, 5]
        : [xc, yF - dist * Math.cos(el), 6 + dist * Math.sin(el)];
    return lookAt(pos, [xc, yF, 6], f, W, H);
  };
  /** The clicks a person makes: the silhouette corners, i.e. the back top edge from above and the front top edge from below. */
  const clicksFrom = (piece: number, elevDeg: number | null, seed: number) => {
    const cam = camFor(piece, elevDeg);
    const above = vFAboveTargets(vplan, piece);
    const yFront = vplan.units[vplan.pieces[piece].units[0]].y0;
    const worlds =
      elevDeg === null
        ? above.map((w, i) => (i >= 4 ? [w[0], yFront, w[2]] : w))
        : above;
    let sd = seed;
    const g = () =>
      ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5) * 0.6;
    return [...worlds, ...vFAboveChecks(vplan, piece)].map((w): MarkedPoint => {
      const q = project(cam, w as [number, number, number]);
      const pt = { x: q.x + g(), y: q.y + g() };
      return { raw: pt, pt, status: 'snapped' };
    });
  };
  it('lists F slots only, 8 fit corners and 4 checks with labels', () => {
    expect(rd.slots.map((s) => s.key)).toEqual(['V1_F', 'V2_F']);
    const s = rd.slots[1];
    expect(rd.targets(s)).toHaveLength(8);
    expect(rd.targetLabels(s)).toHaveLength(8);
    expect(rd.checks(s)).toHaveLength(4);
    expect(rd.checkLabels!(s)).toHaveLength(4);
    // V2 W pin front-bottom corners: x = 92, 98, 137, 143 at y = 42, z = 1
    expect(rd.checks(s)).toEqual([
      [92, 42, 1],
      [98, 42, 1],
      [137, 42, 1],
      [143, 42, 1],
    ]);
    expect(rd.windows(s).length).toBeGreaterThan(10);
  });
  for (const piece of [0, 1])
    it(`piece ${piece + 1}: a camera 28 degrees above picks "above"`, () => {
      const r = rd.rescue!(rd.slots[piece], clicksFrom(piece, 28, 5), image);
      expect(r.chosen?.id).toBe('above');
      expect(r.fits.find((x) => x.id === 'below')!.passes).toBe(false);
      expect(r.chosen!.prec!.checkErr.every((e) => e < 2)).toBe(true);
    });
  for (const piece of [0, 1])
    it(`piece ${piece + 1}: a camera below the pin tops picks "below"`, () => {
      const r = rd.rescue!(rd.slots[piece], clicksFrom(piece, null, 9), image);
      expect(r.chosen?.id).toBe('below');
      expect(r.fits.find((x) => x.id === 'above')!.passes).toBe(false);
    });
  it('refuses with a message when a click is far off or corners are missing', () => {
    const pts = clicksFrom(1, 28, 5);
    pts[4] = { raw: { x: 5, y: 5 }, pt: { x: 5, y: 5 }, status: 'manual' };
    pts[5] = {
      raw: { x: 99, y: 400 },
      pt: { x: 99, y: 400 },
      status: 'manual',
    };
    const bad = fitVFSchemes(vplan, 1, pts, image);
    expect(bad.chosen).toBeNull();
    expect(bad.message).toMatch(/re-click|Neither|Both/);
    const part = fitVFSchemes(vplan, 1, pts.slice(0, 3), image);
    expect(part.chosen).toBeNull();
    expect(part.message).toMatch(/Place all/);
  });
  it('the export entry carries worlds, checks and checkWorlds in the black_v_measure CLICKS format', () => {
    const s = rd.slots[1];
    const pts = clicksFrom(1, 28, 5);
    const r = rd.rescue!(s, pts, image);
    const c = r.chosen!;
    const f = buildClicksFile({
      appVersion: '0.0.0',
      plate: rd.name,
      slot: s,
      image: { name: 'APC.dng', sha256: 'ab', width: W, height: H },
      targets: c.fitWorlds,
      points: c.fitIdx.map((i) => pts[i]),
      checkWorlds: rd.checks(s),
      checks: pts.slice(8),
      camera: c.camera,
      exclusions: [],
      vScheme: c.id,
      overlayConfirmed: true,
    });
    const e = toMeasureEntry(parseClicksFile(JSON.stringify(f)), '/p/a.dng');
    expect(e).toMatchObject({ key: 'V2_F', view: 'F', piece: 1 });
    expect(e.clicks).toHaveLength(8);
    expect(e.worlds).toHaveLength(8);
    expect(e.checks).toHaveLength(4);
    expect(e.checkWorlds).toHaveLength(4);
    expect(f.vScheme).toBe('above');
    expect(f.overlayConfirmed).toBe(true);
  });
});
