// Shared contract between the 3mf library (src/lib/threemf/) and the app/optimizer.
// Do not change without telling the lead.

/** A painted model loaded from a Bambu/Orca 3mf. */
export interface LoadedModel {
  /** Flattened render geometry in world mm (build transforms applied). Each triangle has 3 vertices (non-indexed). */
  positions: Float32Array; // length = 9 * triCount
  /** Paint state per render triangle (sub-triangles from paint_color trees are expanded). 0 = unpainted (uses the part/object extruder), else extruder number (1-based) in the SOURCE file. */
  states: Uint16Array; // length = triCount
  /** Source palette: index i = extruder i+1 in the source file. hex like "#EC008C". */
  sourcePalette: string[];
  /** Which source extruders actually appear on the model (after resolving state 0 to part/object extruder). Sorted ascending. */
  usedExtruders: number[];
  /** Opaque handle the exporter needs (raw zip, parsed XML, etc). */
  raw: unknown;
}

/** One output color: a mix of physical filaments (1-based slots of the active filament set; CMYKW: 1=C 2=M 3=Y 4=K 5=W). */
export interface Recipe {
  slots: number[]; // ascending physical slots, length 1..3
  ratios: number[]; // same length, sum to 1
}

/** Assignment chosen by the optimizer/user for each used source extruder. */
export interface ColorAssignment {
  sourceExtruder: number; // 1-based extruder in source file
  recipe: Recipe;
  previewHex: string; // predicted printed color (vertical wall), written into filament_colour
}

/** Exporter entry point (implemented in src/lib/threemf/export.ts). Returns the new .3mf bytes for a Bambu Lab P3C. */
export type ExportFn = (
  model: LoadedModel,
  assignments: ColorAssignment[],
  /** printer profile / filament set to export for (default: the active ones) */
  ctx?: import('./threemf/export').ExportContext,
) => Promise<Uint8Array>;
/** Loader entry point (implemented in src/lib/threemf/load.ts). */
export type LoadFn = (bytes: ArrayBuffer | Uint8Array) => Promise<LoadedModel>;
