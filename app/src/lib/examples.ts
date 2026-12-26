/**
 * The self-made example models in public/examples (project/design/examples/make_examples.py), loaded on
 * click. `id` is also the name of the preview picture in examples/thumbs.
 */
export const EXAMPLES = [
  { id: 'lighthouse', name: 'Lighthouse', file: 'lighthouse.3mf' },
  { id: 'slopes', name: 'Slopes', file: 'slopes.3mf' },
  { id: 'colours', name: 'Colours', file: 'colours.3mf' },
  { id: 'details', name: 'Details', file: 'details.3mf' },
  { id: 'window', name: 'Window', file: 'window.3mf' },
  { id: 'beach-ball', name: 'Beach ball', file: 'beach-ball.glb' },
] as const;

export type ExampleModel = (typeof EXAMPLES)[number];

/** The bytes of an example as a file, for the app's usual open path. Throws when it is not there. */
export async function fetchExample(file: string): Promise<File> {
  const res = await fetch(`${import.meta.env.BASE_URL}examples/${file}`);
  const type = res.headers.get('content-type') ?? '';
  // a dev server answers a missing file with the page itself
  if (!res.ok || type.includes('text/html')) throw new Error('not found');
  return new File([await res.arrayBuffer()], file);
}
