// Contracts for the v2 fit engine (WS0). Types only: no runtime code lives here.
import type { BlackModel, ModelV2 } from '../../lightmodel/v2/types';
import type { PhotoId } from '../v3/types';

export interface FitV2Options {
  /** 0-based filaments to fit; the others are fixed ("new filaments only"). */
  free?: number[];
  /** 'select' fits both and applies the pre-registered rule. */
  blackModel: BlackModel | 'select';
  fitG?: boolean;
  interior?: 'mirror' | 'cavity';
  /** Per photo: linear RAW input, so gamma is fixed at 1. */
  raw?: Partial<Record<PhotoId, boolean>>;
  photons?: number;
  maxIter?: number;
  workers?: number;
  signal?: AbortSignal;
  onProgress?: (p: FitProgress) => void;
}

export interface FitProgress {
  stage: 'fit' | 'select' | 'rescore';
  iter: number;
  maxIter: number;
  cost: number;
  lambda: number;
}

/** Leave-units-out cross-validation. */
export interface CvReport {
  /** Per group (unit or wedge strip): ids of its observations and their held-out dE00. */
  groups: { id: string; dE00: number[]; unidentified?: boolean }[];
  medianDE00: number;
  /** Median over groups containing the dark filament mixed into a colour. */
  medianBlackInColour: number;
}

export interface SelectionReport {
  chosen: BlackModel | 'none';
  /** Human-readable reason, shown in the dialog. */
  reason: string;
  patch?: { cvMedian: number; cvBlackInColour: number };
  physical?: { cvMedian: number; cvBlackInColour: number };
  /** The patch was not an option because the dark filament is translucent. */
  patchExcluded?: boolean;
}

export interface DiagnosticLine {
  id: string;
  severity: 'info' | 'warn';
  text: string;
}

export interface FitV2Result {
  model: ModelV2;
  /** Per-photo nuisance terms by key, e.g. 'gamma:F', 'gain:F:0', 'offset:T:1', 'sheen:F:wall', 'paper'. */
  nuisance: Record<string, number>;
  /** Posterior sd by parameter key (same keys as the parameter layout). */
  posteriorSd: Record<string, number>;
  residuals: { id: string; dE00: number; dE76: number }[];
  cv?: CvReport;
  selection?: SelectionReport;
  warnings: string[];
  work: { photonSteps: number; passes: number };
}
