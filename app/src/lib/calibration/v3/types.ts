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
  | 'wedgeW';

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
}

export interface ClickPoint {
  px: Pt;
  world: V3;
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
