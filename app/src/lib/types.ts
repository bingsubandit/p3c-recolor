// Shared contract between the 3mf library (src/lib/threemf/) and the app/optimizer.
// Do not change without telling the lead.

/** See LoadedModel.groupKinds. */
export type GroupKind = 'part' | 'paint';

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
  /** Part id per render triangle (one id per emitted mesh instance; paint sub-triangles share their parent's id). Optional: absent for generated models. */
  partIds?: Uint32Array; // length = triCount
  /** Per used source extruder: 'part' = every triangle of it lies in a closed (watertight, consistently oriented) mesh part that carries no face paint, so it can be printed through its volume; 'paint' = surface colour only (face painting, textured import, open meshes). Absent = treat every extruder as 'paint'. */
  groupKinds?: Record<number, GroupKind>;
  /** Meshes placed more than once (the export writes one paint for all of a mesh's placements). */
  repeats?: RepeatedMesh[];
  /** The build items that print something, in file order; only of a 3MF with two or more. */
  items?: ModelItem[];
  /**
   * Print orientation (lib/orientation.ts): the 3MF transform that was applied to `positions` on top of the loaded
   * build transforms. The exporter composes it into every build item. Absent = as loaded.
   */
  orient?: number[];
  /** Opaque handle the exporter needs (raw zip, parsed XML, etc). */
  raw: unknown;
}

/** A build item of a 3MF: an unbroken run of the render triangles, from the previous item's end to its own. */
export interface ModelItem {
  /** index in the file's build */
  item: number;
  end: number;
  /** from the file's settings, else its model file; absent when neither names it */
  name?: string;
  usedExtruders: number[];
  groupKinds: Record<number, GroupKind>;
  /** its mesh instances, in order */
  placements: Placement[];
}

/** One instance of a mesh. */
export interface Placement {
  /** the same number for every instance of one mesh of the file */
  mesh: number;
  /** the linear part of its transform, 9 numbers */
  m: number[];
  /** source extruder */
  ext: number;
  /** its render triangles [first, end), counted from the start of its item */
  range: [number, number];
}

/** The placements of one mesh. */
export interface RepeatedMesh {
  /** the render triangles [first, end) of each placement, in the order of the file */
  ranges: [number, number][];
  /** the source extruder of each placement */
  exts: number[];
  /** some placement is turned, scaled or mirrored against the first */
  turned: boolean;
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
