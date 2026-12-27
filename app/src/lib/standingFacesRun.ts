import { standingFaces, type Standing } from './standingFaces';
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import StandingWorker from './standingFaces.worker?worker&inline';
import { ownBuffer, runWorkerOnce } from './workers';

const cache = new WeakMap<Float32Array, Promise<Standing>>();

/** The faces a model can stand on, found off the main thread and once per geometry. */
export function loadStanding(positions: Float32Array): Promise<Standing> {
  let p = cache.get(positions);
  if (!p) {
    p =
      typeof Worker === 'undefined'
        ? Promise.resolve(standingFaces(positions))
        : runWorkerOnce<Standing>(new StandingWorker(), ownBuffer(positions));
    p.catch(() => cache.delete(positions));
    cache.set(positions, p);
  }
  return p;
}
