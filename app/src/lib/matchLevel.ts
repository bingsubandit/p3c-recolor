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
export type MatchLevelId =
  'exact' | 'veryClose' | 'close' | 'noticeable' | 'different';

export interface MatchLevel {
  id: MatchLevelId;
  /** words shown to the user */
  label: string;
  /** colour class of the badge */
  cls: 'ok' | 'good' | 'warn' | 'bad';
  /** filled bars of the five-bar match meter: Exact and Very close both fill all five (Maia, Dec 12) */
  bars: 1 | 2 | 3 | 4 | 5;
  /** the filaments cannot get near the wanted colour */
  far: boolean;
}

const LABEL: Record<MatchLevelId, string> = {
  exact: 'Exact',
  veryClose: 'Very close',
  close: 'Close',
  noticeable: 'Noticeable difference',
  different: 'Different',
};
const BARS: Record<MatchLevelId, MatchLevel['bars']> = {
  exact: 5,
  veryClose: 5,
  close: 3,
  noticeable: 2,
  different: 1,
};
const CLS: Record<MatchLevelId, MatchLevel['cls']> = {
  exact: 'ok',
  veryClose: 'ok',
  close: 'good',
  noticeable: 'warn',
  different: 'bad',
};

/**
 * Level of a dE00. Bands: below 0.8 Exact, to 1.8 Very close, to 3.3 Close, to 6.7 Noticeable difference,
 * above Different. The level says how close the proposed print colour is to the target; it is not capped by
 * the accuracy of the prediction (Maia, Dec 12).
 */
export function matchLevel(de: number): MatchLevel {
  const x = Math.max(0, de);
  let id: MatchLevelId;
  if (x < PERCEPTIBLE_DE) id = 'exact';
  else if (x < ACCEPTABLE_DE) id = 'veryClose';
  else if (x < PRINT_TOLERANCE_DE) id = 'close';
  else if (x <= DIFFERENT_DE) id = 'noticeable';
  else id = 'different';
  return {
    id,
    label: LABEL[id],
    cls: CLS[id],
    bars: BARS[id],
    far: id === 'different',
  };
}
