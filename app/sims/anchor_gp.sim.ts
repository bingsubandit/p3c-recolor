// Anchor-recipe correction of the v2 bake: learning curve and validation. Rule, frozen before any run:
// project/research/anchor-gp-validation.md (read it; do not edit the rule after the first dispatch).
// Variables: GATE=curve|valid, DRAW=<seed> (curve 301..304, valid 201..208), NREC (default 100), LEVELS (default 1,2,3,4,5),
// COARSE=1 also solves the anchors with CELL_COARSE (valid). Output $SIM_OUT/anchor_gp_<gate>_<draw>.json:
// per key `<anchor cell>/<form>/L<level>` the dE00 of the interpolated value against the full cell solver (CELL_FAST),
// aligned as recipe * 3 + angle index (angles 90, 60, 30); `mc` the seed-to-seed dE00 of the 3700-photon MC bake
// (pairs 7-8 and 9-10, same alignment); rho rows (1 + beta1, se) per angle and channel.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';
import { printableSpecs } from '../src/lib/lightmodel/bakeSpecsV2';
import {
  ANCHOR_ANGLES,
  anchorDesign,
  cellWall,
  correctedLin,
  fitCorrection,
  solveAnchorRows,
} from '../src/lib/lightmodel/v2/anchorGp';
import { CELL_COARSE, CELL_FAST } from '../src/lib/lightmodel/v2/hybrid';
import { predictRecipe } from '../src/lib/lightmodel/v2/predict';
import { bakeModelV2 } from '../src/lib/lightmodel/bakeCoreV2';
import { drawTruth, priorModel, rng } from '../tests/helpers/simObsV3';

const GATE = process.env.GATE ?? 'valid';
const DRAW = Number(process.env.DRAW ?? 201);
const NREC = Number(process.env.NREC ?? 100);
const NFIL = Number(process.env.NFIL ?? 5);
const LEVELS = (process.env.LEVELS ?? '1,2,3,4,5').split(',').map(Number);
const COARSE = process.env.COARSE === '1' || GATE === 'valid';
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const MC_PHOTONS = 3700;

const same = (a: { comps: number[]; ratios: number[] }, b: typeof a) =>
  a.comps.length === b.comps.length &&
  a.comps.every(
    (c, i) => c === b.comps[i] && Math.abs(a.ratios[i] - b.ratios[i]) < 1e-9,
  );

it(`anchor gp ${GATE} ${DRAW}`, () => {
  mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  const m = bakeModelV2(drawTruth(priorModel(), DRAW));
  while (m.filaments.length < NFIL)
    m.filaments.push({
      ...m.filaments[2],
      mut: [...m.filaments[2].mut],
      alb: [...m.filaments[2].alb],
    });
  const n = m.filaments.length;
  const design = anchorDesign(n);
  const r = rng(DRAW);
  const pool = printableSpecs(n).filter(
    (s) => s.comps.length > 1 && !design.specs.some((a) => same(a, s)),
  );
  const recs: typeof pool = [];
  for (let i = 0; i < NREC; i++)
    recs.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const allRows = ANCHOR_ANGLES.flatMap((angle) =>
    design.specs.map((_, spec) => ({ spec, angle })),
  );
  const log: string[] = [];
  const lap = (s: string) =>
    log.push(`${((Date.now() - t0) / 1000).toFixed(0)} s ${s}`);

  // reference: the full cell solver at the validation recipes
  const ref = recs.flatMap((s) =>
    ANCHOR_ANGLES.map((a) => linToLab(cellWall(m, s, a, CELL_FAST))),
  );
  lap('reference done');
  const mc = [
    [7, 8],
    [9, 10],
  ].flatMap(([s1, s2]) =>
    recs.flatMap((s) =>
      ANCHOR_ANGLES.map((a) =>
        deltaE00(
          linToLab(predictRecipe(m, s.comps, s.ratios, a, MC_PHOTONS, s1)),
          linToLab(predictRecipe(m, s.comps, s.ratios, a, MC_PHOTONS, s2)),
        ),
      ),
    ),
  );
  lap('mc done');
  const result: Record<string, unknown> = {
    gate: GATE,
    draw: DRAW,
    n,
    nrec: NREC,
    mc,
    errors: {},
    rho: {},
  };
  const errors = result.errors as Record<string, number[]>;
  const rhoOut = result.rho as Record<string, number[][][]>;
  for (const [kind, cell] of (COARSE
    ? [
        ['fast', CELL_FAST],
        ['coarse', CELL_COARSE],
      ]
    : [['fast', CELL_FAST]]) as [string, typeof CELL_FAST][]) {
    const solved = solveAnchorRows(m, design.specs, allRows, cell);
    lap(`anchors ${kind} solved`);
    for (const level of LEVELS) {
      const keep = design.specs
        .map((_, i) => i)
        .filter((i) => design.level[i] <= level);
      const specs = keep.map((i) => design.specs[i]);
      const rows = solved
        .filter((s) => keep.includes(s.spec))
        .map((s) => ({ ...s, spec: keep.indexOf(s.spec) }));
      for (const rho of [false, true]) {
        const corr = fitCorrection(n, specs, rows, ANCHOR_ANGLES, rho);
        const key = `${kind}/${rho ? 'rho' : 'add'}/L${level}`;
        errors[key] = recs.flatMap((s, i) =>
          ANCHOR_ANGLES.map((a, j) =>
            deltaE00(linToLab(correctedLin(m, corr, s, a)), ref[i * 3 + j]),
          ),
        );
        if (rho)
          rhoOut[key] = corr.fits.map((f) =>
            f.map((g) => [1 + g.beta[1], g.rhoSe ?? NaN]),
          );
        lap(`${key} done`);
      }
    }
  }
  result.log = log;
  writeFileSync(
    resolve(OUT, `anchor_gp_${GATE}_${DRAW}.json`),
    JSON.stringify(result),
  );
}, 21_600_000);
