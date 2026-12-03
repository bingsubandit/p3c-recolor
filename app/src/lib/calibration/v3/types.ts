// Contracts for the calibration plate v3 path (WS0). Types only: no runtime code lives here.
import type { RGB } from '../../color';
import type { ColorAssignment, Recipe } from '../../types';
import type { ObsGeometry, RecipeRef } from '../../lightmodel/v2/types';
import type { ImageLike, Pt } from '../measure';
import type { QualityIssue } from '../photoQuality';

export type V3 = [number, number, number];

export type FeatureKind =
  | 'wall'
  | 'skinK'
  | 'skinW'
  | 'roofF'
  | 'roofT'
  | 'top'
  | 'refK'
  | 'refW'
  | 'pinMid'
  | 'pinLow'
  | 'baseK'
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
  /** Row base and strip base placement (plate coordinates). */
  rowBase: { x0: number; x1: number; y0: number; y1: number };
  stripBase: { x0: number; x1: number; y0: number; y1: number };
  /** Bed-centre offset applied to plate coordinates. */
  origin: { x: number; y: number };
}

export interface PlateV3Plan {
  version: 3;
  units: UnitSpec[];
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
  image: ImageLike;
  clicks: ClickPoint[];
  /** Linear RAW input: gamma is fixed at 1. */
  raw?: boolean;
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
  camera: CameraModel;
  readings: RawReading[];
  features: FeatureBox[];
  issues: QualityIssue[];
  raw?: boolean;
}

export interface ObsReference {
  raw: RGB;
  geometry: ObsGeometry;
  recipe: RecipeRef;
}

export interface ObservationV2 {
  id: string;
  unit?: number;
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
