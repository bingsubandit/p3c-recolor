import { useEffect, useState } from 'react';
import { runThumbnail } from '../lib/orient/run';
import type { LoadedModel } from '../lib/types';

/** px; shown at up to 40 px on a screen of pixel ratio 2 */
const SIZE = 80;
// by model: another model, another picture; a model that goes away takes its picture with it
const made = new WeakMap<LoadedModel, string>();

async function picture(m: LoadedModel): Promise<string> {
  const pixels = await runThumbnail({
    positions: m.positions,
    states: m.states,
    fallback: m.usedExtruders[0] ?? 1,
    palette: m.sourcePalette,
    size: SIZE,
  });
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  c
    .getContext('2d')
    ?.putImageData(
      new ImageData(new Uint8ClampedArray(pixels), SIZE, SIZE),
      0,
      0,
    );
  return c.toDataURL();
}

/** A picture (data URL) per model, as they become ready. */
export function useThumbnails(
  models: readonly LoadedModel[],
): (m: LoadedModel) => string | undefined {
  const [, setTick] = useState(0);
  useEffect(() => {
    let gone = false;
    for (const m of models)
      if (!made.has(m))
        void picture(m).then(
          (url) => {
            made.set(m, url);
            if (!gone) setTick((n) => n + 1);
          },
          (e: Error) => console.error('thumbnail failed', e),
        );
    return () => {
      gone = true;
    };
  }, [models]);
  return (m) => made.get(m);
}
