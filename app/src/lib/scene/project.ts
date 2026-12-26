// The scene as the session stores it and as a restore reads it back (state/session.ts).
import { ROT_IDENT, isIdentityRot } from '../orientation';
import type { ObjectState, ProjectState } from '../state/session';
import type { ProjectDoc } from '../undo/store';
import type { ModelRef, TexParams } from '../undo/modelRef';
import { placedObject, type PlacedObject } from './scene';

/**
 * The stored form of the document. `tex` is what the texture controls show, which may be ahead of the conversion
 * of the object they belong to; `recordOf` is where an object's files are kept.
 */
export function storedProject(
  doc: Pick<ProjectDoc, 'objects' | 'pal' | 'params' | 'hidden' | 'active'>,
  tex: TexParams,
  recordOf: (ref: ModelRef) => string,
): ProjectState {
  return {
    objects: doc.objects.map(
      (o): ObjectState => ({
        id: o.id,
        name: o.name,
        colours: o.colours,
        record: recordOf(o.source),
        plate: o.plate,
        at: o.at,
        tex: o.source.source ? tex : null,
        ...(o.source.source && o.source.texMode
          ? { texMode: o.source.texMode }
          : {}),
        ...(isIdentityRot(o.rot) ? {} : { rot: o.rot }),
      }),
    ),
    palette: doc.pal,
    params: doc.params,
    hidden: doc.hidden,
    active: doc.active,
  };
}

/** Whether a stored object and palette still describe the model that was read from the object's files. */
export function storedFits(
  saved: ProjectState,
  o: ObjectState,
  ref: ModelRef,
): boolean {
  const used = ref.loaded.usedExtruders;
  const ids = new Set(Object.values(o.colours));
  return (
    used.length === Object.keys(o.colours).length &&
    used.every((e) => o.colours[e] !== undefined) &&
    ids.size === Object.keys(saved.palette.targets).length &&
    [...ids].every((id) => saved.palette.targets[id] !== undefined)
  );
}

/** The object a stored one and its loaded source make. */
export const restoredObject = (
  o: ObjectState,
  ref: ModelRef,
  /** the settings a texture was just converted with */
  tex?: TexParams,
): PlacedObject =>
  placedObject(ref, o.name, {
    id: o.id,
    colours: o.colours,
    rot: o.rot ?? ROT_IDENT,
    plate: o.plate,
    at: o.at,
    tex,
  });
