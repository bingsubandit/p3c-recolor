// The registered steps of the see-through test (project/test-prints/s3c-seethrough/REGISTRATION.md): H1 (unfitted
// predictions), H2 (fit of the fit pieces, choice of the form, predictions), H3 (mixtures with calibrated cyan and
// white) and the score. Shared by sims/s3c_plate_run.sim.ts and the rehearsal test.
import {
  START,
  FORMS,
  BGS,
  chooseForm,
  defaultRig,
  fitForm,
  materialsOf,
  predictPiece,
  diff,
  valueAt,
  type Form,
  type Materials,
  type Optics,
  type Params,
  type Reading,
  type FitResult,
} from '../../src/lib/benchmark/s3cModel';
import { PIECES, type Piece } from '../../src/lib/benchmark/s3cPlate';
import {
  errors,
  judge,
  noiseFloor,
  summarise,
  whiteUncertainty,
  type Arm,
} from '../../src/lib/benchmark/s3cScore';
import type { PlateMeasurements } from '../../src/lib/calibration/s3c/s3cPlateReadout';
import { modelFromSet } from '../../src/lib/filaments';
import { BACK_K, BACK_W } from '../../src/lib/lightmodel/v2/opacity';
import type { RGB } from '../../src/lib/color';
import { spools } from './s3cPlateSpools';

export const PREDICTIONS = 's3c-plate-predictions-v1';
/** A fitted scattering at or above this (1/mm, the least cloudy of C, M, Y: docs/transparency-model.md) reopens PETG. */
export const CLOUDY_MUS = 0.86;

export interface Estimate {
  /** the app's default estimate of the six spools: optics by material, and its boundary ratio */
  today: Materials;
  ri: number;
  hex: { blue: string; orange: string };
}

export function estimate(): Estimate {
  const set = spools();
  const m = modelFromSet({ id: 's3c', name: 's3c', filaments: set });
  const of = (slot: number): Optics => {
    const f = m.filaments[slot - 1];
    return { mut: [...f.mut], alb: [...f.alb], g: 0 };
  };
  return {
    today: {
      cyan: of(1),
      orange: of(2),
      blue: of(3),
      white: of(5),
      clear: of(6),
    },
    ri: m.ri,
    hex: { orange: set[1].hex, blue: set[2].hex },
  };
}

export interface Predictions {
  schema: typeof PREDICTIONS;
  stage: 'H1' | 'H2' | 'H3';
  estimate: Estimate;
  fit?: { fits: FitResult[]; form: Form; params: Params; cloudy: boolean };
  arms: Record<string, Arm>;
}

function armOf(
  m: Materials,
  form: Form,
  ri: number,
  pieces: readonly Piece[],
  rW: number = BACK_W,
): Arm {
  const rig = { ...defaultRig(form, ri), rW };
  return Object.fromEntries(pieces.map((p) => [p.id, predictPiece(m, p, rig)]));
}

const starting = (e: Estimate) =>
  materialsOf(START, e.hex, {
    cyan: e.today.cyan,
    white: e.today.white,
  });

export function predictH1(e: Estimate = estimate()): Predictions {
  return {
    schema: PREDICTIONS,
    stage: 'H1',
    estimate: e,
    arms: {
      today: armOf(e.today, 'S0', e.ri, PIECES),
      'unfitted-S0': armOf(starting(e), 'S0', e.ri, PIECES),
      'unfitted-S1': armOf(starting(e), 'S1', e.ri, PIECES),
    },
  };
}

const mean = (v: RGB[]): RGB =>
  [0, 1, 2].map((c) => v.reduce((a, x) => a + x[c], 0) / v.length) as RGB;

export function fitReadings(m: PlateMeasurements): Reading[] {
  return PIECES.filter((p) => p.role === 'fit').flatMap((p) => {
    const r = m.pieces[p.id];
    if (!r) return [];
    return BGS.filter((bg) => r[bg].length > 0).map((bg) => ({
      piece: p,
      bg,
      value: mean(r[bg]),
    }));
  });
}

export function predictH2(
  h1: Predictions,
  m: PlateMeasurements,
  opts: Parameters<typeof fitForm>[5] = {},
): Predictions {
  if (m.unlock.pure || m.unlock.mixtures)
    throw new Error('H2 is fitted before any held-out piece is read');
  if (!m.rd) throw new Error('H2: the lamp photo (r_d) is missing');
  const e = h1.estimate;
  const readings = fitReadings(m);
  const fits = FORMS.map((f) => fitForm(f, readings, e.hex, e.ri, m.rd!, opts));
  const best = chooseForm(fits);
  const mats = materialsOf(best.params, e.hex, {
    cyan: e.today.cyan,
    white: e.today.white,
  });
  return {
    schema: PREDICTIONS,
    stage: 'H2',
    estimate: e,
    fit: {
      fits,
      form: best.form,
      params: best.params,
      cloudy: best.params.musClear >= CLOUDY_MUS,
    },
    arms: { 'chosen-estimate': armOf(mats, best.form, e.ri, PIECES) },
  };
}

/** Mixtures with the calibrated optics of cyan and white (the calibration chosen at the stage 2 exit). */
export function predictH3(
  h2: Predictions,
  calibrated: { cyan: Optics; white: Optics },
): Predictions {
  const { form, params } = h2.fit!;
  const e = h2.estimate;
  return {
    ...h2,
    stage: 'H3',
    arms: {
      'chosen-calibrated': armOf(
        materialsOf(params, e.hex, calibrated),
        form,
        e.ri,
        PIECES.filter((p) => p.family === 'mixture'),
      ),
    },
  };
}

const ids = (family: Piece['family']) =>
  PIECES.filter((p) => p.family === family && p.role !== 'fit').map(
    (p) => p.id,
  );

/** The one score. No colour value goes into the report, only differences. */
export function score(
  h1: Predictions,
  h2: Predictions,
  h3: Predictions | undefined,
  m: PlateMeasurements,
) {
  const baselines = (family: 'pure' | 'mixture') =>
    Object.fromEntries(
      Object.entries(h1.arms).map(([name, arm]) => [
        name,
        summarise(errors(m, arm, ids(family))),
      ]),
    );
  const chosen = h2.arms['chosen-estimate'];
  const families = {
    pure: judge(m, chosen, 'pure'),
    'mixture-estimate': judge(m, chosen, 'mixture'),
    ...(h3
      ? {
          'mixture-calibrated': judge(
            m,
            h3.arms['chosen-calibrated'],
            'mixture',
          ),
        }
      : {}),
  };
  const [still, flat] = ['clear-standing-3', 'clear-3'].map((i) => m.pieces[i]);
  const standing =
    still && flat
      ? Object.fromEntries(
          BGS.filter((bg) => still[bg].length && flat[bg].length).map((bg) => [
            bg,
            {
              againstFlat: diff(mean(still[bg]), mean(flat[bg])),
              againstPrediction: diff(
                valueAt(chosen['clear-standing-3'], bg, m.rd!),
                mean(still[bg]),
              ),
            },
          ]),
        )
      : undefined;
  return {
    form: h2.fit!.form,
    params: h2.fit!.params,
    cloudy: h2.fit!.cloudy,
    floor: noiseFloor(m),
    families,
    baselines: { pure: baselines('pure'), mixture: baselines('mixture') },
    standing,
    whiteBoard: sensitivity(h2, m),
  };
}

/** Grey card: how the median colour error of the chosen form moves when the white board moves by its uncertainty. */
function sensitivity(h2: Predictions, m: PlateMeasurements) {
  const u = whiteUncertainty(m, BACK_W);
  if (!u) return undefined;
  const uMean = (u[0] + u[1] + u[2]) / 3;
  const { form, params } = h2.fit!;
  const e = h2.estimate;
  const mats = materialsOf(params, e.hex, {
    cyan: e.today.cyan,
    white: e.today.white,
  });
  return [-1, 1].map((sign) => {
    const rW = BACK_W + sign * uMean;
    const k = (rW - BACK_K) / (BACK_W - BACK_K);
    const moved: PlateMeasurements = {
      ...m,
      pieces: Object.fromEntries(
        Object.entries(m.pieces).map(([id, p]) => {
          const scale = (v: RGB) =>
            v.map((x) => BACK_K + (x - BACK_K) * k) as RGB;
          return [id, { ...p, W: p.W.map(scale), K: p.K.map(scale) }];
        }),
      ),
    };
    const arm = armOf(
      mats,
      form,
      e.ri,
      PIECES.filter((p) => moved.pieces[p.id]),
      rW,
    );
    return {
      rW,
      pure: summarise(errors(moved, arm, ids('pure'))).colour.median,
      mixture: summarise(errors(moved, arm, ids('mixture'))).colour.median,
    };
  });
}
