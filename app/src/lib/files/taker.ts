// Which model takes files given without one: the files an open model, or one that failed to open, lacks.
import { extOf, isSupportedName } from '../textured/read';
import type { MissingKind } from '../textured/types';
import { isModelName } from './intake';
import { fileFinder } from './match';

export interface Lacking {
  id: number;
  missing: readonly MissingKind[];
  /** the references to what is missing, as written in the model or its MTL */
  wants: readonly string[];
  /** the path of the model file */
  model: string;
}

const kindOf = (name: string): MissingKind => {
  const ext = extOf(name);
  return ext === 'mtl' || ext === 'bin' ? ext : 'images';
};

/**
 * 'pending': the model that failed to open for want of `pending`. An id: that object of the plate. Undefined: the
 * files hold a model, or none lacks a file of their kinds. With several objects a file has to be one an object
 * refers to (match.ts); the `picked` one goes first.
 */
export function takerOf(
  objects: readonly Lacking[],
  files: readonly { name: string }[],
  pending: readonly MissingKind[],
  picked?: number,
): number | 'pending' | undefined {
  const given = files.filter((f) => isSupportedName(f.name));
  if (!given.length || given.some((f) => isModelName(f.name))) return undefined;
  const kinds = new Set(given.map((f) => kindOf(f.name)));
  const takes = (missing: readonly MissingKind[]) =>
    missing.some((k) => kinds.has(k));
  if (takes(pending)) return 'pending';
  const find = fileFinder(given);
  const fits = objects.filter(
    (o) =>
      takes(o.missing) &&
      (objects.length === 1 || o.wants.some((ref) => find(ref, o.model))),
  );
  return (fits.find((o) => o.id === picked) ?? fits[0])?.id;
}
