// The orientation jobs in a one-shot worker each; aborting terminates it, so the latest request wins.
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import OrientWorker from './orient.worker?worker&inline';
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

const meshOf = (m: MeshInput): MeshInput => ({
  positions: m.positions,
  states: m.states,
  usedExtruders: m.usedExtruders,
});

// one model at a time: the normals of a big mesh are large
let last: { key: Float32Array; value: PreparedMesh } | null = null;

export const preparedOf = (positions: Float32Array): PreparedMesh | undefined =>
  last?.key === positions ? last.value : undefined;

/** `prepareMesh`, once per geometry, off the main thread. */
export async function loadPrepared(m: MeshInput): Promise<PreparedMesh> {
  const have = preparedOf(m.positions);
  if (have) return have;
  const value = makeWorker
    ? await run<PreparedMesh>({ prepare: meshOf(m) })
    : prepareMesh(m);
  last = { key: m.positions, value };
  return value;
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
    ? run<Uint8ClampedArray>({ thumb: input })
    : Promise.resolve(drawThumbnail(input));

export const orientNow = (input: OrientInput): Oriented => orientJob(input);
