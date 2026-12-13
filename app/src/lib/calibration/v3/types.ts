import type { LensWarp } from '../raw/lens';
// Contracts for the calibration plate v3 path (WS0). Types only: no runtime code lives here.
import type { RGB } from '../../color';
import type { ColorAssignment, Recipe } from '../../types';
import type { ObsGeometry, RecipeRef } from '../../lightmodel/v2/types';
import type { ImageLike, Pt } from '../measure';
import type { QualityIssue } from '../photoQuality';
import type { PaperNormalisation, PaperStrip } from './paper';

export type V3 = [number, number, number];

export type FeatureKind =
  | 'wall'
  | 'skinK'
  | 'skinW'
  | 'roofF'
  | 'roofT'
  | 'top'
  | 'pinMid'
  | 'pinLow'
  | 'pinRoofF'
  | 'pinRoofT'
  | 'pinTop'
  | 'wedgeK'
  | 'wedgeW'
  /** A window on the black base in front of the units (T, row pieces): a K sample for the K field. */
  | 'base';

/** F = front, T = overhead, B = optional backlit. */
export type PhotoId = 'F' | 'T' | 'B';

export type Orient = 'wall' | 'roof' | 'top';

/** One probe unit of the plate. */
export interface UnitSpec {
  index: number;
  label: string;
  /** 1-based slots, as in the strip project. */
  recipe: Recipe;
  /** Mixed-slot number the recipe is printed with (the physical slot for solos). */
  slot: number;
  /** Left edge of the unit on the bed, mm (plate coordinates). */
  x0: number;
  /** Front face of the unit, mm (plate coordinates); pieces stand at different y. */
  y0: number;
  /** Index of the piece (plan.pieces) the unit is on. */
  piece: number;
}

/** Pin layout between the units: one pin per gap, alternating black and white, or a black and a white pin per gap. */
export type PinLayout = 'alternate' | 'pairs';

/**
 * One separately photographed piece of the plate: a row of units with its own base and pins, or the wedge
 * strip. Photo F or T of a piece shows that piece only; the photo-to-piece mapping is the piece index passed
 * to measureV3 (V3Photo.piece).
 */
export interface PieceSpec {
  id: string;
  kind: 'row' | 'wedge';
  /** Unit indices on the piece (row), left to right. */
  units: number[];
  /** Global index of the piece's first pin (row); pins are numbered across pieces. */
  pinFirst: number;
  /** Number of pins (row). */
  pinCount: number;
  /** Photos that measure the piece. */
  photos: PhotoId[];
  /** The piece's own base (plate coordinates). */
  base: { x0: number; x1: number; y0: number; y1: number };
}

/** A wedge-strip group: one filament, tiles of increasing thickness over a K|W half base. */
export interface WedgeGroup {
  /** 1-based filament slot. */
  slot: number;
  /** Left edge of the group on the bed, mm. */
  x0: number;
  /** Strip row, 0 or 1 (row 1 is the reserved ladder area, used with more than 4 groups). */
  row: number;
  /** Tile thicknesses, mm. */
  tiles: number[];
}

/** Every constant of calplate_v3_make.py, in mm. */
export interface PlateGeometry {
  /** Unit width, depth, pitch; pin width. */
  uw: number;
  ud: number;
  pitch: number;
  pinw: number;
  /** Pin widths by colour, mm: a white pin is wide (translucent sideways), a black one narrow (opaque). `pinw` is the black width. */
  pinwK: number;
  pinwW: number;
  /** z levels: K core bottom/top, W core top, roof start, top. */
  zK0: number;
  zK1: number;
  zW1: number;
  zRF: number;
  zTop: number;
  /** Wedge tile size, strip depth, base thickness; number of thickness steps. */
  tile: number;
  sd: number;
  sbase: number;
  steps: number;
  lineWidth: number;
  wallLoops: number;
  /** Pin layout. pitch is the mean unit pitch (uw + the mean width of the pins in a gap): unit x positions follow the pin widths (pins.ts rowOffsets). */
  pinLayout: PinLayout;
  /** Strip base placement (plate coordinates); the row bases are in plan.pieces. */
  stripBase: { x0: number; x1: number; y0: number; y1: number };
  /** Bed-centre offset applied to plate coordinates. */
  origin: { x: number; y: number };
}

export interface PlateV3Plan {
  version: 3;
  units: UnitSpec[];
  /** The separately photographed pieces, in plate order (rows first, the wedge strip last). */
  pieces: PieceSpec[];
  wedge: WedgeGroup[];
  /** 1-based slots of the K and W references. */
  refK: number;
  refW: number;
  /** True when the K reference is not opaque. */
  refTranslucent: boolean;
  /** Skin thickness, mm. */
  skin: 0.42 | 0.84;
  geometry: PlateGeometry;
  assignments: ColorAssignment[];
  /** Active 1-based slots the plan was made for. */
  available: number[];
  /** Set for "new filaments only" plans. */
  only?: number[];
}

export interface FeatureBox {
  feature: FeatureKind;
  /** Plan piece the box is on (set by layoutBoxes). */
  piece?: number;
  unit?: number;
  group?: number;
  tile?: number;
  photo: PhotoId;
  /** Plate coordinates, mm. */
  corners3d: [V3, V3, V3, V3];
  stat: 'median' | 'p30';
  /** Feature ids of the local references. */
  refs?: { k: string; w: string };
}

/** 3x4 projective camera. */
export interface CameraModel {
  kind: 'dlt';
  /** Row-major 3x4. */
  P: number[];
  rmsPx: number;
  /** Principal point (px) of the pinhole fit (FitOptions.principal); absent for the free DLT camera. The guards need it. */
  principal?: Pt;
  /**
   * DNG WarpRectilinear lens distortion (raw/lens.ts). `P` is the pinhole of the corrected image; `project`
   * maps its points through the warp onto the uncorrected pixels that were clicked. Absent: pinhole only.
   */
  lens?: LensWarp;
}

export interface ClickPoint {
  px: Pt;
  world: V3;
  /** Noise of the click in px: about 0.3 for a snapped corner, 1 to 2 for a hand click (clicks.ts statuses). Default 1. */
  sigma?: number;
}

export interface V3Photo {
  id: PhotoId;
  /** Index of the plan piece this photo shows. */
  piece: number;
  image: ImageLike;
  clicks: ClickPoint[];
  /**
   * Held-out check corners: clicked like the fit points but not used in the fit; their reprojection error
   * through the fitted camera is the honest measure of the click precision (see quality.ts).
   */
  checks?: ClickPoint[];
  /** Linear RAW input: gamma is fixed at 1. */
  raw?: boolean;
  /** White paper beside the piece (paper reference path, see paper.ts). */
  paper?: PaperStrip;
}

export interface RawReading {
  /** Feature id, matching FeatureBox ids from the layout. */
  id: string;
  /** Decoded-linear reading. */
  lin: RGB;
  /** Pixel count. */
  n: number;
  clipFrac: number;
  crushFrac: number;
  /** Robust spread of the sampled pixels, for sigma. */
  spread: number;
  /** Glare statistics of the window's pixels (lightfield.ts, uncertainty.ts). */
  glare?: GlareStats;
  /** Pin features: the reading of the central 50% of the pin's face width (the field fit uses these). */
  central?: { lin: RGB; n: number; clipFrac: number };
  /** Relative sigma of the reading from where the window lands: click noise through the camera fit times the local gradient. */
  geom?: number;
}

/** What the pixels of a window say about glare. */
export interface GlareStats {
  /** p90 / p30 of the linear luminance (1 = no tail). */
  tail: number;
  /** p90 - p30 of the linear luminance (mean of the channels), minus the spread that pixel noise alone gives (1.81 x the lower-half sd). */
  excess: number;
  /** Periodic stripes across the bead direction: relative amplitude x autocorrelation peak, 0 to 1. */
  stripe: number;
  /** Shift of the bright tail toward the neutral chromaticity (0 = none, 1 = fully neutral), coloured windows only. */
  chroma: number;
}

export interface MeasuredV3 {
  /** Index of the plan piece the photo shows. */
  piece: number;
  camera: CameraModel;
  readings: RawReading[];
  features: FeatureBox[];
  issues: QualityIssue[];
  raw?: boolean;
  /** Set when the readings were divided by the paper beside the piece (paper.ts); the pin pair is then not used. */
  normalisation?: PaperNormalisation;
  /**
   * Set by the robust pipeline (robust.ts): per window, the propagated dE00 uncertainty and its verdict. The
   * observation builder adds sigma in quadrature to the observation sigma and drops excluded windows.
   */
  uncertainty?: Record<string, WindowUncertainty>;
}

/** Propagated uncertainty of one window (uncertainty.ts). */
export interface WindowUncertainty {
  /** dE00 (one standard deviation of the signed dE00 of the window's normalised colour). */
  sigma: number;
  /** 'full': sigma <= 1.0; 'weighted': 1.0 to 2.5; 'excluded': above 2.5. */
  status: 'full' | 'weighted' | 'excluded';
  /** Why a window is weighted or excluded: the largest component ("glare", "light field" ...). */
  reason?: string;
}

export interface ObsReference {
  raw: RGB;
  geometry: ObsGeometry;
  recipe: RecipeRef;
}

export interface ObservationV2 {
  id: string;
  unit?: number;
  /** Plan piece (and so photo) the observation comes from. */
  piece?: number;
  feature: FeatureKind;
  photo: PhotoId;
  recipe: RecipeRef;
  geometry: ObsGeometry;
  /** Raw decoded-linear reading. */
  raw: RGB;
  /** Local K and W references; null when none is usable (single-point fallback). */
  ref: { k: ObsReference; w: ObsReference } | null;
  orient: Orient;
  /** Lab sigma. */
  sigma: number;
  warnings: string[];
  /** True when a translucent K reference makes the observation depend on the model. */
  refModelDependent?: boolean;
}

/** Error class of a joint-likelihood window: one estimated model-error scale per class (fitv2/joint.ts). */
export type JointClass = 'wall' | 'roof' | 'top' | 'wedge' | 'pinW' | 'pinK';

/**
 * One window of one photo as the joint likelihood sees it (fitv2/joint.ts): the raw decoded-linear mean of the
 * window, the recipe and geometry the optics predict for it (samples and the W and K pins alike) and where it lies
 * in the photo's light field. Photos of the same view and piece (frames) are separate photos with their own nuisances.
 */
export interface JointWindow {
  /** Layout box id (shared by the frames of a view). */
  id: string;
  /** Photo key: type, piece and frame, e.g. 'F0.1'. */
  photoKey: string;
  photo: PhotoId;
  piece: number;
  frame: number;
  feature: FeatureKind;
  role: 'sample' | 'W' | 'K';
  recipe: RecipeRef;
  geometry: ObsGeometry;
  orient: Orient;
  cls: JointClass;
  /** Field group of the photo (the surfaces that have their own scale: walls, roofs, tops). */
  group: number;
  /** Position along the piece in [-1, 1] and the window height, mm. */
  u: number;
  z: number;
  /** Raw decoded-linear mean of the window. */
  raw: RGB;
  /** Relative sd of the mean from pixel statistics and window placement (not model error). */
  statRel: number;
  n: number;
  clipFrac: number;
  crushFrac: number;
  /** W pins: darkness of the neighbouring units per channel (bleed regressor); 0 elsewhere. */
  dark?: RGB;
  /** Glare statistics of the window, kept as a hint for the user interface only. */
  glare?: GlareStats;
  /** Channels left out of the likelihood of this window (sensitivity studies; default none). */
  dropChannels?: number[];
}
