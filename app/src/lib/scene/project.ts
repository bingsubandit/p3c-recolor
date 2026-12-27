// The plate as the session stores it and as a restore reads it back (state/session.ts).
import { ROT_IDENT, isIdentityRot } from '../orientation';
import type { ObjectState, ProjectState } from '../state/session';
import type { ProjectDoc } from '../undo/store';
import type { ModelRef, TexParams } from '../undo/modelRef';
import { placedObject, type PlacedObject } from './scene';
import type { ShareRaw } from './share';

/** A model name without its extension. */
export const stem = (name: string) => name.replace(/\.\w+$/i, '');

const itemsOf = (o: PlacedObject): number[] | undefined =>
  (o.source.loaded.raw as Partial<ShareRaw> | null | undefined)?.items;

/** The file every object is a share of, by its name; undefined: they are not all shares of one. */
export function splitFile(
  objects: readonly PlacedObject[],
): string | undefined {
  const files = objects[0]?.source.files;
  return files && objects.every((o) => itemsOf(o) && o.source.files === files)
    ? stem(files[0].name)
    : undefined;
}

/**
 * The stored form of the document. `tex` is what the texture controls show, which may be ahead of the conversion
 * of the object they belong to; `recordOf` is where an object's files are kept.
 */
export function storedProject(
  doc: Pick<ProjectDoc, 'objects' | 'pal' | 'params' | 'hidden' | 'active'>,
  tex: TexParams,
  recordOf: (ref: ModelRef) => string,
  /** the object the controls belong to (of one object: that one) */
  texOf?: number,
): ProjectState {
  return {
    objects: doc.objects.map(
      (o): ObjectState => ({
        id: o.id,
        name: o.name,
        colours: o.colours,
        record: recordOf(o.source),
        ...(itemsOf(o) ? { items: itemsOf(o) } : {}),
        ...(itemsOf(o) && o.source.files
          ? { file: stem(o.source.files[0].name) }
          : {}),
        at: o.at,
        tex: o.source.source
          ? doc.objects.length === 1 || o.id === texOf
            ? tex
            : (o.tex ?? tex)
          : null,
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

/** Whether a stored object's colours are those of the model read from its files, all of them in the palette. */
export function coversModel(
  saved: ProjectState,
  o: ObjectState,
  ref: ModelRef,
): boolean {
  const used = ref.loaded.usedExtruders;
  return (
    used.length === Object.keys(o.colours).length &&
    used.every((e) => o.colours[e] !== undefined) &&
    Object.values(o.colours).every(
      (id) => saved.palette.targets[id] !== undefined,
    )
  );
}

/** Whether a stored object and palette still describe the model that was read from the object's files. */
export function storedFits(
  saved: ProjectState,
  o: ObjectState,
  ref: ModelRef,
): boolean {
  return (
    coversModel(saved, o, ref) &&
    new Set(Object.values(o.colours)).size ===
      Object.keys(saved.palette.targets).length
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
    at: o.at,
    tex,
  });
