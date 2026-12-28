// The second registered analysis of the see-through test (project/research/s3c-finite-tile-registration-2026-12-28.md):
// the readings, loss, starts, held-out pieces, limits and verdicts of the frozen one, with tiles of real size.
import {
  BGS,
  FIT_STARTS,
  diff,
  materialsOf,
  nelderMead,
  type Materials,
  type Optics,
  type Params,
  type PieceModel,
  type Reading,
} from '../../src/lib/benchmark/s3cModel';
import {
  BASE_MM,
  MIXES,
  MIX_MM,
  PIECES,
  type Piece,
} from '../../src/lib/benchmark/s3cPlate';
import {
  errors,
  judge,
  noiseFloor,
  summarise,
  type Arm,
} from '../../src/lib/benchmark/s3cScore';
import {
  GAP_MM,
  GRID,
  READ_MM,
  atScreen,
  floorOf,
  lookupRgb,
  values,
  type Layers,
  type Scene,
  type Table,
} from '../../src/lib/benchmark/s3cFinite';
import type { PlateMeasurements } from '../../src/lib/calibration/s3c/s3cPlateReadout';
import { BACK_K, BACK_W } from '../../src/lib/lightmodel/v2/opacity';
import type { RGB } from '../../src/lib/color';
import { CLOUDY_MUS, fitReadings, type Estimate } from './s3cPlateSteps';

export const FINITE = 's3c-finite-predictions-v1';
/** Paths and first seed of a mixture value (one trace per piece, background and channel). */
export const MIX_PATHS = 1_000_000;
export const MIX_SEED = 70_000;

export const tableKey = (p: Pick<Piece, 'size' | 't'>) =>
  `${p.size[0]}x${p.size[1]}x${p.t}`;

/** A prediction at the measured screen reflectance, in the shape the frozen score takes. */
const model = (W: RGB, K: RGB, T: RGB): PieceModel => ({
  W,
  K,
  T: { ts: T, rs: [0, 0, 0], reach: [1, 1, 1], reachReturn: [1, 1, 1] },
});

type Pure = 'clear' | 'blue' | 'orange';
const absorption = (o: Optics) =>
  o.mut.map((m, c) => m * (1 - o.alb[c])) as RGB;

export function predictPure(
  table: Table,
  m: Materials,
  p: Pick<Piece, 'mat' | 'size' | 't'>,
  mus: number,
  rd: RGB,
): PieceModel {
  const t = table[tableKey(p)];
  const a = absorption(m[p.mat as Pure]);
  return model(
    lookupRgb(t.W, a, mus),
    lookupRgb(t.K, a, mus),
    lookupRgb(t.T, a, mus, rd),
  );
}

/** Layers of any piece in one channel (the frozen `stackOf`: Clear base, then colour below and Clear on top). */
export function layersOf(
  m: Materials,
  p: Pick<Piece, 'mat' | 't'>,
  c: number,
): Layers {
  const mix = MIXES[p.mat];
  const parts: [Optics, number][] = [];
  if (!mix) parts.push([m[p.mat as Pure], p.t]);
  else {
    parts.push([m.clear, BASE_MM]);
    for (let i = 0; i < Math.round(MIX_MM / 0.2); i++) {
      const z = BASE_MM + 0.2 * i;
      parts.push([m[mix.colour], z + 0.2 * mix.share], [m.clear, z + 0.2]);
    }
  }
  return {
    top: parts.map((x) => x[1]),
    mua: parts.map(([o]) => o.mut[c] * (1 - o.alb[c])),
    mus: parts.map(([o]) => o.mut[c] * o.alb[c]),
  };
}

/** A piece traced directly. `change` alters the scene (what-if runs of the rehearsal only). */
export function tracePiece(
  m: Materials,
  p: Pick<Piece, 'mat' | 'size' | 't' | 'n'>,
  rd: RGB,
  paths: number,
  seed: number,
  change: Partial<Scene> = {},
): PieceModel {
  const v = BGS.map(
    (bg, k) =>
      [0, 1, 2].map((c) =>
        atScreen(
          values(
            {
              w: p.size[0],
              h: p.size[1],
              layers: layersOf(m, p, c),
              floor: floorOf(bg, BACK_W, BACK_K),
              gap: GAP_MM,
              read: READ_MM,
              ...change,
            },
            paths,
            seed + 100 * p.n + 10 * k + c,
          ),
          rd[c],
        ),
      ) as RGB,
  );
  return model(v[0], v[1], v[2]);
}

export interface FiniteFit {
  params: Params;
  loss: number;
  evals: number;
  cloudy: boolean;
  /** the strengths left the table: no prediction is made */
  outside: boolean;
}

const NONE: Optics = { mut: [1, 1, 1], alb: [0, 0, 0], g: 0 };
export function fitFinite(
  table: Table,
  readings: Reading[],
  hex: Estimate['hex'],
  rd: RGB,
): FiniteFit {
  if (readings.some((r) => r.piece.role !== 'fit'))
    throw new Error('fit: only fit readings may be given');
  const pieces = readings.map(
    (r) => PIECES.find((p) => p.id === r.piece.id) as Piece,
  );
  const from = (x: number[]): Params => {
    const [muaClear, musClear, tint] = x.map(Math.exp);
    return { muaClear, musClear, tint };
  };
  const loss = (x: number[]) => {
    const q = from(x);
    const m = materialsOf(q, hex, { cyan: NONE, white: NONE });
    let sum = 0;
    readings.forEach((r, i) => {
      const t = table[tableKey(pieces[i])][r.bg];
      const a = absorption(m[pieces[i].mat as Pure]);
      sum += diff(lookupRgb(t, a, q.musClear, rd), r.value);
    });
    return sum / readings.length;
  };
  const runs = FIT_STARTS.map((s) =>
    nelderMead(
      loss,
      [s.muaClear, s.musClear, s.tint].map(Math.log),
      0.7,
      0.01,
      300,
    ),
  );
  const best = runs.reduce((a, b) => (b.f < a.f ? b : a));
  const params = from(best.x);
  const m = materialsOf(params, hex, { cyan: NONE, white: NONE });
  const most = Math.max(...absorption(m.blue), ...absorption(m.orange));
  return {
    params,
    loss: best.f,
    evals: runs.reduce((a, r) => a + r.evals, 0),
    cloudy: params.musClear >= CLOUDY_MUS,
    outside:
      params.musClear >= GRID.mus.at(-1)! ||
      Math.max(most, params.muaClear) > GRID.mua.at(-1)!,
  };
}

export interface FinitePredictions {
  schema: typeof FINITE;
  stage: 'F2' | 'F3';
  estimate: Estimate;
  rd: RGB;
  fit: FiniteFit;
  arms: Record<string, Arm>;
}
const isMix = (p: Piece) => p.family === 'mixture';

/** F2, beside the frozen H2: fit on the fit pieces, then every piece with estimated cyan and white. */
export function predictF2(
  table: Table,
  e: Estimate,
  m: PlateMeasurements,
  mixPaths = MIX_PATHS,
): FinitePredictions {
  if (m.unlock.pure || m.unlock.mixtures)
    throw new Error('F2 is fitted before any held-out piece is read');
  if (!m.rd) throw new Error('F2: the lamp photo (r_d) is missing');
  const rd = m.rd;
  const fit = fitFinite(table, fitReadings(m), e.hex, rd);
  const mats = materialsOf(fit.params, e.hex, {
    cyan: e.today.cyan,
    white: e.today.white,
  });
  const arm: Arm = {};
  if (!fit.outside)
    for (const p of PIECES)
      arm[p.id] = isMix(p)
        ? tracePiece(mats, p, rd, mixPaths, MIX_SEED)
        : predictPure(table, mats, p, fit.params.musClear, rd);
  return {
    schema: FINITE,
    stage: 'F2',
    estimate: e,
    rd,
    fit,
    arms: { 'finite-estimate': arm },
  };
}

/** F3, beside the frozen H3: the mixtures with calibrated cyan and white. */
export function predictF3(
  f2: FinitePredictions,
  calibrated: { cyan: Optics; white: Optics },
  mixPaths = MIX_PATHS,
): FinitePredictions {
  const mats = materialsOf(f2.fit.params, f2.estimate.hex, calibrated);
  const arm: Arm = {};
  if (!f2.fit.outside)
    for (const p of PIECES.filter(isMix))
      arm[p.id] = tracePiece(mats, p, f2.rd, mixPaths, MIX_SEED);
  return { ...f2, stage: 'F3', arms: { 'finite-calibrated': arm } };
}

/** The frozen verdicts (`judge`) on the finite predictions. No colour value goes into the report. */
export function scoreFinite(
  f2: FinitePredictions,
  f3: FinitePredictions | undefined,
  m: PlateMeasurements,
) {
  const one = (arm: Arm, family: 'pure' | 'mixture') =>
    f2.fit.outside
      ? { verdict: 'fail' as const, reason: 'fit outside the table' }
      : judge(m, arm, family);
  const arm = f2.arms['finite-estimate'];
  return {
    fit: f2.fit,
    floor: noiseFloor(m),
    families: {
      pure: one(arm, 'pure'),
      'mixture-estimate': one(arm, 'mixture'),
      ...(f3
        ? { 'mixture-calibrated': one(f3.arms['finite-calibrated'], 'mixture') }
        : {}),
    },
    fitPieces: summarise(
      errors(
        m,
        arm,
        PIECES.filter((p) => p.role === 'fit').map((p) => p.id),
      ),
    ),
  };
}

/** What each pair of verdicts leads to (registration, "What follows"). */
export const FOLLOWS = {
  'pass/pass':
    'registered form and strengths become the default; the finite result is reported',
  'pass/fail':
    'registered form and strengths become the default; the finite model is not used',
  'fail/pass':
    'gate stays open; the finite strengths are the one bounded fix, labelled unverified, tested on the reprint',
  'fail/fail':
    'gate stays open; the app keeps its estimate, labelled unverified; new fix, then the reprint',
} as const;

/** Per family. A verdict other than pass or fail comes from the readings alone, so it holds for both analyses. */
export function outcome(
  first: { families: Record<string, { verdict: string }> },
  second: { families: Record<string, { verdict: string }> },
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(first.families).map(([k, f]) => {
      const s = second.families[k]?.verdict;
      const key = `${f.verdict}/${s}`;
      return [
        k,
        key in FOLLOWS
          ? FOLLOWS[key as keyof typeof FOLLOWS]
          : `no decision: registered ${f.verdict}, finite ${s ?? 'not scored'}`,
      ];
    }),
  );
}
