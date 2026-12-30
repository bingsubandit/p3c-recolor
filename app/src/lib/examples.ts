import type { PaletteState } from './palette';
import type { PlacedObject } from './scene/scene';

/**
 * The self-made example models in public/examples (project/design/examples/make_examples.py), loaded on
 * click. `id` is also the name of the preview picture in examples/thumbs.
 */
export const EXAMPLES: readonly ExampleModel[] = [
  { id: 'lighthouse', name: 'Lighthouse', file: 'lighthouse.3mf' },
  { id: 'slopes', name: 'Slopes', file: 'slopes.3mf' },
  { id: 'colours', name: 'Colours', file: 'colours.3mf' },
  { id: 'details', name: 'Details', file: 'details.3mf' },
  { id: 'window', name: 'Window', file: 'window.3mf', glass: '#4F8FD0' },
  { id: 'beach-ball', name: 'Beach ball', file: 'beach-ball.glb' },
];

/** How transparent an example's glass is asked to be. */
export const GLASS_PERCENT = 80;

export interface ExampleModel {
  id: string;
  name: string;
  file: string;
  /** solid parts of this colour start transparent */
  glass?: string;
}

/**
 * The palette with the glass of an example transparent. Only colours of `object`, the example just put on the
 * plate, are touched: a colour of another object merged with its glass is taken apart from it first.
 */
export function withGlass(
  pal: PaletteState,
  object: Pick<PlacedObject, 'source' | 'colours'>,
  glass: string | undefined,
): PaletteState {
  const model = object.source.loaded;
  const ids = model.usedExtruders
    .filter(
      (e) =>
        model.groupKinds?.[e] === 'part' &&
        model.sourcePalette[e - 1]?.toLowerCase() === glass?.toLowerCase(),
    )
    .map((e) => object.colours[e]);
  if (!ids.length) return pal;
  return {
    ...pal,
    links: pal.links.filter(([a, b]) => !ids.includes(a) && !ids.includes(b)),
    transparency: {
      ...pal.transparency,
      ...Object.fromEntries(
        ids.map((id) => [
          id,
          { kind: 'clear' as const, percent: GLASS_PERCENT },
        ]),
      ),
    },
  };
}

/** The bytes of an example as a file, for the app's usual open path. Throws when it is not there. */
export async function fetchExample(file: string): Promise<File> {
  const res = await fetch(`${import.meta.env.BASE_URL}examples/${file}`);
  const type = res.headers.get('content-type') ?? '';
  // a dev server answers a missing file with the page itself
  if (!res.ok || type.includes('text/html')) throw new Error('not found');
  return new File([await res.arrayBuffer()], file);
}
