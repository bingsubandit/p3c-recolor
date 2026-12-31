// Types for textured / vertex-colored model import.
import type { MappingMode } from '../onestep/solve';

/** Decoded texture with the factor already baked in (packed 0xRRGGBB sRGB per texel). */
export interface TexData {
  w: number;
  h: number;
  /** sRGB bytes packed as r<<16|g<<8|b, row 0 = first row in the image file. */
  rgb: Int32Array;
  /** true: v=0 is the bottom row (OBJ / three flipY default); false: v=0 is the first row (glTF). */
  flipY: boolean;
  /** 1000 repeat, 1001 clamp, 1002 mirror (three constants). */
  wrapS: number;
  wrapT: number;
  /** 3x3 uv transform, three Matrix3 column-major elements (identity if none). */
  matrix: number[];
}

export interface SurfaceMaterial {
  /** Flat color, sRGB bytes packed. Used when no texture. */
  flat: number;
  tex?: TexData;
  /** uv attribute index the texture uses (0 = uv, 1 = uv1). */
  uvChannel: number;
}

/** Triangle soup source in the SOURCE frame (before orientation/scale), indexed. */
export interface SourceMesh {
  /** xyz per vertex, world-baked. */
  pos: Float32Array;
  /** uv per vertex (2 floats) or undefined. When textures use channel 1, uv1 is used instead. */
  uv?: Float32Array;
  uv1?: Float32Array;
  /** per-vertex color, 3 floats in 0..1, LINEAR light (multiplies the texture in linear space). */
  color?: Float32Array;
  tris: Uint32Array;
  /** material index per triangle */
  triMat: Uint16Array;
  materials: SurfaceMaterial[];
  /** default up axis of the format */
  upAxis: 'y' | 'z';
  warnings: string[];
  format: string;
  /** files the model refers to that were not given and would change its colours */
  missing?: MissingKind[];
  /** the references to them, as written in the model or its MTL */
  wants?: string[];
  /** the places, in the list of files read, of those it looked up and found, the model among them */
  used?: number[];
}

/** In the order they are asked for. */
export const MISSING_KINDS = ['bin', 'mtl', 'images'] as const;
export type MissingKind = (typeof MISSING_KINDS)[number];

export interface ConvertOptions {
  /** Longest side in mm. */
  sizeMm: number;
  /** Palette size N (2..16). */
  paletteSize: number;
  /** Per-component cost of the one-step palette (mean-ΔE00 units); 0 = closest colour. */
  lambda?: number;
  /** Move into the printable range (default: the solver's current mode). */
  mappingMode?: MappingMode;
  /** Max subdivision depth per triangle. */
  maxDepth: number;
  /** Soft cap on total leaf triangles. */
  maxLeaves: number;
  upAxis: 'y' | 'z';
  /** bed center (mm). */
  bedCenter: [number, number];
}

export const DEFAULT_CONVERT: Omit<ConvertOptions, 'upAxis' | 'bedCenter'> = {
  sizeMm: 80,
  paletteSize: 8,
  maxDepth: 5,
  maxLeaves: 600_000,
};

/** Raw payload stored in LoadedModel.raw for textured models. */
export interface TexturedRaw {
  kind: 'textured';
  /** xyz per vertex in mm (bed placed). */
  verts: Float32Array;
  tris: Uint32Array;
  /** Encoded paint_color per original triangle (states 1-based = palette index + 1). */
  paint: string[];
  nSource: number;
  /** most frequent state (used as object extruder). */
  dominantState: number;
  /**
   * Export as separate 3mf parts (volumes) instead of one painted mesh: triangle ranges of `tris` with the
   * paint state (source extruder) each part prints with. `paint` is ignored then.
   */
  parts?: {
    name: string;
    state: number;
    first: number;
    count: number;
    /** model_settings.config metadata of this part; replaces `settings` for it (default: `settings`). */
    settings?: Record<string, string>;
  }[];
  /** model_settings.config metadata written on the object and on every part without its own `settings` (parts export only). */
  settings?: Record<string, string>;
}

export interface ConvertResult {
  stats: {
    sourceTris: number;
    leaves: number;
    depthUsed: number;
    ms: { sample: number; cluster: number; paint: number };
    /** area fraction per palette entry */
    areaFrac: number[];
  };
}
