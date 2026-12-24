/**
 * Clean-estimate arms for the Dec 13 card (E2c primary, E2c-rb1 sensitivity), built with no owner-fitted
 * input and saved before any photo colour is read. Spec and derivations:
 * project/test-prints/card-2026-12-13/predictions/README.md ("Clean arm (E2c)").
 * Run: LAYOUT=<layout.json> OUT=<out.json> PHOTONS=20000 npx vitest run -c sims/vitest.sims.config.ts sims/card_predictions_clean.sim.ts
 */
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  BUILTIN_SET,
  WHITE_LEVEL,
  modelFromSet,
  type FilamentSet,
} from '../src/lib/filaments';
import { bakeRecipes } from '../src/lib/lightmodel/bakeCore';
import { hexToLin, linToHex, linToLab, type RGB } from '../src/lib/color';
import {
  internalDiffuseReflectance,
  plaIndex,
} from '../src/lib/internalReflectance';
import modelCone from '../tests/fixtures/historical/model_cone.json';

type M3 = [RGB, RGB, RGB];
const mul = (m: M3, v: RGB): RGB =>
  m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) as RGB;
const D50: RGB = [0.96422, 1, 0.82521];
// Bradford D50 -> D65 (Lindbloom)
const BRADFORD: M3 = [
  [0.9555766, -0.0230393, 0.0631636],
  [-0.0282895, 1.0099416, 0.0210077],
  [0.0122982, -0.020483, 1.3299098],
];
// XYZ (D65) -> linear sRGB (IEC 61966-2-1)
const XYZ_TO_SRGB: M3 = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
];
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;
function labD50ToLin(L: number, a: number, b: number) {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > EPS ? t ** 3 : (116 * t - 16) / KAPPA);
  const yr = L > KAPPA * EPS ? fy ** 3 : L / KAPPA;
  const xyz50: RGB = [inv(fx) * D50[0], yr * D50[1], inv(fz) * D50[2]];
  const unclamped = mul(XYZ_TO_SRGB, mul(BRADFORD, xyz50));
  const lin = unclamped.map((v) => Math.min(1, Math.max(0, v))) as RGB;
  return { unclamped, lin, hex: linToHex(lin) };
}

it('card predictions, clean arms', () => {
  const layoutPath = process.env.LAYOUT!;
  const outPath = process.env.OUT!;
  const photons = Number(process.env.PHOTONS ?? 20000);
  const layout = JSON.parse(readFileSync(layoutPath, 'utf8')) as {
    cells: { index: number; label: string }[];
  };
  const NAMES = ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'];
  const specs = layout.cells.map((c) => {
    const o = c.label
      .split('·')
      .map((s) => {
        const m = /^(\w+) (\d+)%$/.exec(s.trim());
        if (!m || NAMES.indexOf(m[1]) < 0)
          throw new Error(`cannot parse ${c.label}`);
        return [NAMES.indexOf(m[1]), Number(m[2]) / 100];
      })
      .sort((a, b) => a[0] - b[0]);
    return { comps: o.map((x) => x[0]), ratios: o.map((x) => x[1]) };
  });

  const process50 = {
    Cyan: labD50ToLin(55, -37, -50),
    Magenta: labD50ToLin(48, 74, -3),
    Yellow: labD50ToLin(89, -5, 93),
  } as const;
  const clean: FilamentSet = {
    id: 'clean-e2c',
    name: 'E2c clean set',
    filaments: BUILTIN_SET.filaments.map(({ optics: _o, id: _i, ...f }) => {
      const p = process50[f.name as keyof typeof process50];
      if (p) {
        const { td: _t, ...rest } = f;
        return { ...rest, hex: p.hex };
      }
      return { ...f }; // K and W keep the published hex and TD of BUILTIN_PUBLISHED
    }),
  };

  const nPla = plaIndex();
  const ri = internalDiffuseReflectance(nPla);
  const layer = 0.2;
  const depth = 3 * 0.4;
  const arms = [
    { name: 'E2c', rback: ri },
    { name: 'E2c-rb1', rback: 1 },
  ];
  const fmt = (lin: RGB) => ({
    lin: lin.map((v) => Math.round(v * 1e5) / 1e5),
    lab: linToLab(lin).map((v) => Math.round(v * 100) / 100),
    hex: linToHex(lin),
  });
  const armOut = arms.map((arm) => {
    const model = modelFromSet(clean, {
      photons,
      seed: 7,
      // the record's inversion kernel (the default until Dec 16, S1); the engine kernel is the default now
      kernel: 'v1',
      shared: { rback: arm.rback, ri, layer, depth },
    });
    const lins = bakeRecipes(model, specs, { photons, angles: [90], seed: 7 });
    const mb = model.measuredBase!;
    return {
      arm: arm.name,
      shared: {
        rback: model.rback,
        ri: model.ri,
        layer: model.layer,
        depth: model.depth,
      },
      bK: mb[3],
      bW: mb[4],
      estimateOptics: model.filaments,
      cells: lins.map((r) => fmt(r.lin[0] as RGB)),
    };
  });
  // bases the intake used for the existing arms (owner-fitted model_cone.json), recorded for mechanical scoring
  const cone = modelCone.measuredBase as number[][];
  const out = {
    layout: layoutPath,
    layoutSha256: createHash('sha256')
      .update(readFileSync(layoutPath))
      .digest('hex'),
    photons,
    seed: 7,
    angle: 90,
    whiteLevel: WHITE_LEVEL,
    plaIndex589nm: nPla,
    ri,
    filaments: clean.filaments.map((f) => ({
      name: f.name,
      brand: f.brand,
      hex: f.hex,
      td: f.td ?? null,
    })),
    fogra39ProcessSolids: Object.fromEntries(
      Object.entries(process50).map(([k, v]) => [
        k,
        { unclampedLinearSrgbD65: v.unclamped, linear: v.lin, hex: v.hex },
      ]),
    ),
    scoringBases: {
      note: 'cell = (raw-K)/(W-K)*(bW-bK)+bK, linear RGB; each arm uses its own bW/bK; E0, E2, H keep the intake bases',
      E0: {
        bK: cone[3],
        bW: cone[4],
        source: 'model_cone.json measuredBase (intake)',
      },
      E2: {
        bK: cone[3],
        bW: cone[4],
        source: 'model_cone.json measuredBase (intake)',
      },
      H: {
        bK: cone[3],
        bW: cone[4],
        source: 'model_cone.json measuredBase (intake)',
      },
      ...Object.fromEntries(
        armOut.map((a) => [
          a.arm,
          {
            bK: a.bK,
            bW: a.bW,
            source:
              'own clean model measuredBase = max(0.02, hexLin*WHITE_LEVEL)',
          },
        ]),
      ),
    },
    arms: Object.fromEntries(
      armOut.map((a) => [
        a.arm,
        { shared: a.shared, estimateOptics: a.estimateOptics },
      ]),
    ),
    cells: layout.cells.map((c, i) => ({
      index: c.index,
      recipe: c.label,
      ...Object.fromEntries(armOut.map((a) => [a.arm, a.cells[i]])),
    })),
  };
  writeFileSync(outPath, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`wrote ${outPath}`);
});
