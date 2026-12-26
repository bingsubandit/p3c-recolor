import { useMemo } from 'react';
import {
  estimatePlates,
  objectLayers,
  type LayerGeometry,
  type ObjectInput,
  type ObjectLayers,
  type PrintEstimate,
  type Process,
} from '../lib/printEstimate';
import { filamentRows, type FilamentRow } from '../lib/printSummary';

export interface EstimateObject extends Omit<ObjectInput, 'process'> {
  /** the slicing of the object as it lies on the bed (lib/orient/job.ts); null until there is one */
  geometry: LayerGeometry | null;
  /** the plate it prints on */
  plate: number;
  /** its own process, where the objects' differ (several objects); absent: the input's */
  process?: Process;
}

export interface PrintEstimateInput {
  objects: readonly EstimateObject[];
  process: Process;
  /** the palette's recipes belong to another table: nothing is estimated */
  stale: boolean;
  filaments: Parameters<typeof filamentRows>[1];
}

/**
 * The print estimate of the open objects: the slicing of the meshes (slow) does not depend on the mixes and comes with
 * the orientation; the estimate itself follows every recipe change. `objects` must keep its identity while nothing in
 * it changes.
 */
export function usePrintEstimate(i: PrintEstimateInput): {
  estimate: PrintEstimate | null;
  rows: FilamentRow[];
} {
  const { objects, process, stale, filaments } = i;
  const estimate = useMemo(() => {
    if (stale || !objects.length) return null;
    const plates: ObjectLayers[][] = [];
    for (const { geometry, plate, process: own, ...inp } of objects) {
      if (!geometry) return null;
      (plates[plate] ??= []).push(
        objectLayers(geometry, { ...inp, process: own ?? process }),
      );
    }
    return estimatePlates(plates, process);
  }, [objects, stale, process]);
  const rows = useMemo(
    () => (estimate ? filamentRows(estimate, filaments) : []),
    [estimate, filaments],
  );
  return { estimate, rows };
}
