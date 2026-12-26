// The orientation jobs in a one-shot worker each; aborting terminates it, so the latest request wins.
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import OrientWorker from './orient.worker?worker&inline';
import { rememberAreas } from '../palette';
import { runWorkerOnce } from '../workers';
import {
  orientJob,
  prepareMesh,
  type MeshInput,
  type OrientInput,
  type Oriented,
  type Pose,
  type PreparedMesh,
} from './job';
import { drawThumbnail, type ThumbInput } from '../thumbnail';

let makeWorker: (() => Worker) | null =
  typeof Worker === 'undefined' ? null : () => new OrientWorker();

/** Tests: run the jobs in this worker (null: on the calling thread). */
export function setOrientWorker(make: (() => Worker) | null): void {
  makeWorker = make;
}

/** Whether jobs run off the calling thread. Without workers (node, jsdom) they run at once. */
export const orientInWorker = (): boolean => !!makeWorker;

type Msg<T> = { pose?: Pose; done?: T };

const run = <T>(
  job: unknown,
  signal?: AbortSignal,
  onPose?: (p: Pose) => void,
): Promise<T> =>
  runWorkerOnce<T, Msg<T>>(makeWorker!(), job, {
    signal,
    onMessage: (d) => {
      if (d.done) return { value: d.done };
      if (d.pose) onPose?.(d.pose);
      return undefined;
    },
  });

// posting copies the mesh: a job that nobody cancels gets a task of its own, so that several copies do not add up
const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));

const meshOf = (m: MeshInput): MeshInput => ({
  positions: m.positions,
  states: m.states,
  usedExtruders: m.usedExtruders,
});

// Once per geometry, and every open one: several objects ask in turn, and a cache of one made each of them evict
// the other for ever. Freed with the geometry.
const made = new WeakMap<Float32Array, PreparedMesh>();
const making = new WeakMap<Float32Array, Promise<PreparedMesh>>();

export const preparedOf = (positions: Float32Array): PreparedMesh | undefined =>
  made.get(positions);

/** `prepareMesh`, once per geometry, off the main thread. */
export function loadPrepared(m: MeshInput): Promise<PreparedMesh> {
  const { positions } = m;
  const have = made.get(positions);
  if (have) return Promise.resolve(have);
  let p = making.get(positions);
  if (!p) {
    p = (
      makeWorker
        ? nextTask().then(() => run<PreparedMesh>({ prepare: meshOf(m) }))
        : Promise.resolve().then(() => prepareMesh(m))
    ).then((value) => {
      made.set(positions, value);
      rememberAreas(positions, value.areas);
      return value;
    });
    making.set(positions, p);
    void p.finally(() => making.delete(positions)).catch(() => {});
  }
  return p;
}

export function runOrient(
  input: OrientInput,
  signal: AbortSignal,
  onPose: (p: Pose) => void,
): Promise<Oriented> {
  return run<Oriented>({ orient: input }, signal, onPose);
}

/** `drawThumbnail` off the main thread. */
export const runThumbnail = (input: ThumbInput): Promise<Uint8ClampedArray> =>
  makeWorker
    ? nextTask().then(() => run<Uint8ClampedArray>({ thumb: input }))
    : Promise.resolve(drawThumbnail(input));

export const orientNow = (input: OrientInput): Oriented => orientJob(input);
