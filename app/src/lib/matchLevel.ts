// Match levels: words for the CIEDE2000 distance between a row's wanted colour and the colour the app
// predicts for its mix. Derivation, sources and the honesty cap: docs/match-levels.md. Every number below
// is either quoted from a source or computed from quoted ones; none is hand-picked.
//
// Sources (all reported in dE00 unless noted):
//  - Paravina et al. 2015, J Esthet Restor Dent 27 (S1) S1-S9, doi 10.1111/jerd.12149 (adopted by
//    ISO/TR 28642:2016): 175 observers, surface colours in a viewing booth. 50:50 perceptibility threshold
//    dE00 0.8 (dEab 1.2), 50:50 acceptability threshold dE00 1.8 (dEab 2.7).
//  - Ghinea et al. 2010, J Dent 38 e57-e64, doi 10.1016/j.jdent.2010.07.008: perceptibility 1.25 to 1.30,
//    acceptability 2.23 to 2.25. Brackets the Paravina values from above (a smaller panel, 13 observers).
//  - Print tolerance: ISO 12647-2 allows dEab 5 on CMYK solids (X-Rite quotes 2 to 5 as the usual printing
//    limits). It is converted to dE00 with the dE00/dEab ratio of the Paravina study at its acceptability
//    point, 1.8 / 2.7 = 2/3, giving 3.3.
//  - Prediction accuracy of this app after calibration: median dE00 3.68 on the held-out calibration check
//    print (data/benchmark/results.md, "Calibration check print, paper normalisation"; 3.34 with paper+K
//    normalisation, 3.37 on the model test print, which is no longer a clean set).

/** 50:50 perceptibility threshold (Paravina 2015). Below it two surface colours look the same. */
export const PERCEPTIBLE_DE = 0.8;
/** 50:50 acceptability threshold (Paravina 2015). Below it a difference seen side by side is accepted. */
export const ACCEPTABLE_DE = 1.8;
/** ISO 12647-2 solid-colour tolerance, dEab 5, as dE00: 5 * (1.8 / 2.7). */
export const PRINT_TOLERANCE_DE = 5 * (ACCEPTABLE_DE / 2.7);
/**
 * Beyond twice the print tolerance a mix is not "a bit off" any more: it is out of tolerance by more than
 * the tolerance itself. This is the one boundary derived by a stated rule instead of read from a study.
 */
export const DIFFERENT_DE = 2 * PRINT_TOLERANCE_DE;
/** The app's own prediction error (median dE00 on unseen mixes after calibration); see the header. */
export const PREDICTION_FLOOR_DE = 3.7;

export type MatchLevelId =
  'exact' | 'veryClose' | 'close' | 'asClose' | 'noticeable' | 'different';

export interface MatchLevel {
  id: MatchLevelId;
  /** words shown to the user */
  label: string;
  /** colour class of the badge */
  cls: 'ok' | 'good' | 'warn' | 'bad';
  /** the filaments cannot get near the wanted colour */
  far: boolean;
}

const LABEL: Record<MatchLevelId, string> = {
  exact: 'Exact',
  veryClose: 'Very close',
  close: 'Close',
  asClose: 'As close as we can predict',
  noticeable: 'Noticeable difference',
  different: 'Different',
};
const CLS: Record<MatchLevelId, MatchLevel['cls']> = {
  exact: 'ok',
  veryClose: 'ok',
  close: 'good',
  asClose: 'ok',
  noticeable: 'warn',
  different: 'bad',
};

/**
 * Level of a dE00. Bands: below 0.8 Exact, to 1.8 Very close, to 3.3 Close, to 6.7 Noticeable difference,
 * above Different. `floor` is the honesty cap: a dE00 below it is not told apart from "as good as the
 * prediction can be" (pass 0 to see the uncapped bands).
 */
export function matchLevel(
  de: number,
  floor: number = PREDICTION_FLOOR_DE,
): MatchLevel {
  const x = Math.max(0, de);
  let id: MatchLevelId;
  if (x < floor) id = 'asClose';
  else if (x < PERCEPTIBLE_DE) id = 'exact';
  else if (x < ACCEPTABLE_DE) id = 'veryClose';
  else if (x < PRINT_TOLERANCE_DE) id = 'close';
  else if (x <= DIFFERENT_DE) id = 'noticeable';
  else id = 'different';
  // the cap never softens a dE00 at or above the floor
  return { id, label: LABEL[id], cls: CLS[id], far: id === 'different' };
}
