// Contracts for the v2 fit engine (WS0). Types only: no runtime code lives here.
import type { BlackModel, ModelV2 } from '../../lightmodel/v2/types';
import type { PhotoId } from '../v3/types';
import type { JointOptions } from './joint';
import type { StopReason } from './lm';

export interface FitV2Options {
  /** 0-based filaments to fit; the others are fixed ("new filaments only"). */
  free?: number[];
  /**
   * Photon kernel of `runFitV2`: 'cpu' (default, WebAssembly on the worker pool) or 'gpu' (WebGPU, opt-in; batches of
   * runs on `gpu`, default `navigator.gpu`; the adding-doubling and cell evaluations stay on the CPU). Without an adapter
   * or when the startup self-test fails, the fit warns and runs on the CPU. `fitV2Sync` is CPU only. A fit uses one
   * backend throughout; a fixed seed gives the same result on a given backend, not across backends.
   */
  backend?: 'cpu' | 'gpu';
  /** The WebGPU object of the 'gpu' backend (node: `nodeGpu()`); default `navigator.gpu`. */
  gpu?: GPU;
  /** 'select' fits both and applies the pre-registered rule. */
  blackModel: BlackModel | 'select';
  fitG?: boolean;
  interior?: 'mirror' | 'cavity';
  /** Per photo type (all pieces): linear RAW input, so gamma is fixed at 1. */
  raw?: Partial<Record<PhotoId, boolean>>;
  photons?: number;
  maxIter?: number;
  /** LM noise stop factor Z (see lm.ts `noiseZ`); 0 turns it off. */
  noiseZ?: number;
  /** 'pred' (rule 1) or 'accepted' (rule 2), see lm.ts. */
  noiseRule?: 'pred' | 'accepted';
  /**
   * Opt-in retrospective approximation (project/research/fit-methods-literature.md, E1): the fit runs as a sequence of
   * stages, each at its own photon count and seed offset, warm-started from the previous one. Unset (default): the
   * single fixed-seed fit of `photons` and `maxIter`, unchanged.
   */
  staged?: StagedOptions;
  /**
   * General-model terms of the black-physics plan, frozen at the model's values (default 0) unless named here, so a
   * fit without this option is unchanged. 'deposit' is one shared per-visit deposit d (mm, key 'deposit', bounds
   * [0, 0.05]) or one per free filament (keys 'deposit:<i>'); rLayer / rLoop are the interface reflectances
   * (keys 'rLayer', 'rLoop', bounds [0, 0.5]). No priors (a very wide one for numerical stability only).
   */
  general?: GeneralFree;
  /** With general terms free: false runs one start only (default: two starts, lower cost kept). */
  multiStart?: boolean;
  /**
   * Joint photometric likelihood (fitv2/joint.ts): the fit takes the raw windows of the photos instead of the
   * normalised observations (the `obs` argument is then ignored) and estimates the per-photo field, black level and
   * sheen together with the optics by variable projection. Unset: the ratio form on the observations, unchanged.
   */
  joint?: JointOptions;
  /**
   * Opt-in multi-fidelity evaluation (plan steps 2-3, E2 variant H): exact 1D rows by adding-doubling alone, other rows
   * by AD plus a Monte Carlo gap measured at the start of each stage (hybriddriver.ts). Unset: the fit is unchanged, except that a staged fit defaults to `{ cell: true }` (E3 H', accepted; `hybrid: false` opts out).
   * `cell` routes mixed walls, skins and roofs to the 2D cell solver (exact values, adjoint gradients); `cellRoofs: true`
   * also routes roofs to the cell (default false: roofs take the AD_lo + Monte Carlo gap route). `budgetMs` ends the fit at the first iteration or stage boundary after that wall-clock time.
   */
  hybrid?:
    | false
    | {
        budgetMs?: number;
        cell?: boolean;
        /** Diagnostics: mirror-interior rows to adding-doubling (hybrid.ts `RouteOpts.forceAd`). */
        forceAd?: boolean;
        cellRoofs?: boolean;
        cellOptions?: import('../../lightmodel/v2/cell2d').CellOptions;
      };
  /**
   * Diagnostics only: the model whose parameters the fit starts from (priors stay centred on the first argument). With
   * `maxIter` 0 (or staged stages of maxIter 0) the cost at that model is evaluated and returned.
   */
  startModel?: ModelV2;
  /**
   * Multi-start fits: natural value by parameter key (the keys of `FitV2Result.params`) of the start vector, applied on
   * top of the start of `startModel` / the prior centre. Keys not in the layout are ignored. Unset: unchanged.
   */
  startParams?: Record<string, number>;
  /**
   * Profile likelihood (diagnostics): natural value by parameter key held fixed during the fit (the start vector is set
   * to it and its bounds collapse, so the active set freezes it). Keys not in the layout are ignored. Unset: unchanged.
   */
  fixParams?: Record<string, number>;
  workers?: number;
  signal?: AbortSignal;
  onProgress?: (p: FitProgress) => void;
}

export interface GeneralFree {
  deposit?: 'shared' | 'perFilament';
  rLayer?: boolean;
  rLoop?: boolean;
}

export interface FitStage {
  photons: number;
  /** Accepted iterations of this stage. */
  maxIter: number;
  /** Added to every prediction's seed in this stage. */
  seedOffset: number;
  /** Consecutive rejected trials that end this stage; default `StagedOptions.stageRejects`. */
  maxReject?: number;
}

export interface StagedOptions {
  stages: FitStage[];
  /** A stage ends after this many consecutive rejected trials (default 2). */
  stageRejects?: number;
  /**
   * Weight every data and anchor row by 1 / sqrt(1 + rowVar), the Monte Carlo variance of the residual added to its
   * observation variance; the weights come from the first evaluation of each stage and stay fixed in it.
   */
  weightMc?: boolean;
}

/** The staged schedule of the E1 study: 4000, 12 000 and 40 000 photons. */
export const E1_STAGES: FitStage[] = [
  { photons: 4000, maxIter: 6, seedOffset: 0 },
  { photons: 12000, maxIter: 4, seedOffset: 1299709 },
  { photons: 40000, maxIter: 3, seedOffset: 2750159 },
];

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
  /**
   * Per-photo nuisance terms by key, e.g. 'gamma:F0', 'gain:F1:0', 'offset:T0:1', 'sheen:F0:wall', 'paper'; the photo
   * key is the photo type and the plan piece it shows (params.ts photoKey).
   */
  nuisance: Record<string, number>;
  /** Posterior sd by parameter key (same keys as the parameter layout). */
  posteriorSd: Record<string, number>;
  /** Natural lower bound and one-sided 95 % upper limit of every general term that ended on its lower bound. */
  boundLimits?: Record<string, { lower: number; upper95: number }>;
  residuals: { id: string; dE00: number; dE76: number }[];
  cv?: CvReport;
  selection?: SelectionReport;
  warnings: string[];
  work: { photonSteps: number; passes: number };
  /** 0.5 * |residuals|^2 of the fit objective (priors included) at the optimum. */
  cost?: number;
  /** Monte Carlo sd of `cost` (delta method from the kernel variances). */
  costSd?: number;
  iterations?: number;
  /**
   * True only when the (last) LM loop met a real criterion: relative cost change of an accepted step under 1e-3,
   * the projected Newton decrement under 1e-3 of the cost, KKT at the bounds, or the noise stop. Hitting the
   * iteration cap, the reject limit or the time budget leaves it false and is named in `stopReason`.
   */
  converged?: boolean;
  /** Why the last LM loop ended: 'converged' | 'noise' | 'rejects' | 'maxIter' | 'budget'. */
  stopReason?: StopReason;
  /** Per LM stage (one entry unstaged): photons, accepted iterations, stop reason and final cost. */
  stages?: {
    photons: number;
    iterations: number;
    stopReason: StopReason;
    cost: number;
  }[];
  /** Multi-start fits (general terms free): cost, stop reason and stages of each start, in order (R floor, 0.15). */
  starts?: {
    cost: number;
    stopReason?: StopReason;
    iterations?: number;
    stages?: FitV2Result['stages'];
  }[];
  /** Keys of the parameters held at a bound by an outward gradient at the end. */
  boundActive?: string[];
  /** Correlation matrix of the general terms (deposit, rLoop, ...) from the posterior covariance, over `keys`. */
  generalCorrelation?: { keys: string[]; values: number[] };
  /** The LM loop ended on the Monte Carlo noise stop. */
  noiseStopped?: boolean;
  /** Median dE00 between two independent-seed evaluations of the same prediction at the re-score photons. */
  mcFloor?: number;
  /** Work of the fit loop alone, before the re-score. */
  fitWork?: { photonSteps: number; passes: number };
  /** Posterior covariance in natural units, row-major over `keys` (posteriorSd is the root of its diagonal). */
  covariance?: { keys: string[]; values: number[] };
  /** Natural value of every fitted parameter by key (the keys of posteriorSd). */
  params?: Record<string, number>;
  /** Joint fit only: the estimated model-error scales, the robust weight of every window and the identifiability check. */
  joint?: {
    tau: Record<string, number>;
    weights: Record<string, number>;
    /** Per photo: smallest and largest eigenvalue of the unregularised Gram of the nuisance columns (green channel). */
    eig: Record<string, { all: number[]; noSheen: number[] }>;
    nWindows: number;
  };
}
