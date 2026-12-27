// The orientation jobs in a one-shot worker each; aborting terminates it, so the latest request wins.
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import OrientWorker from './orient.worker?worker&inline';
import { rememberAreas } from '../palette';
import { defaultWorkerCount, ownBuffer, runWorkerOnce } from '../workers';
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

// as many workers at once as the page's other pools, however many objects ask
let queue = { running: 0, waiting: [] as (() => void)[] };

/** Tests: run the jobs in this worker (null: on the calling thread). */
export function setOrientWorker(make: (() => Worker) | null): void {
  makeWorker = make;
  queue = { running: 0, waiting: [] };
}

/** Whether jobs run off the calling thread. Without workers (node, jsdom) they run at once. */
export const orientInWorker = (): boolean => !!makeWorker;

const aborted = () => new DOMException('aborted', 'AbortError');

/** `start` once a worker is free; `first`: ahead of those already waiting. */
function inTurn<T>(
  start: () => Promise<T>,
  signal: AbortSignal | undefined,
  first: boolean,
): Promise<T> {
  const q = queue;
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(aborted());
    const go = () => {
      signal?.removeEventListener('abort', leave);
      q.running++;
      void new Promise<T>((r) => r(start()))
        .finally(() => {
          q.running--;
          q.waiting.shift()?.();
        })
        .then(resolve, reject);
    };
    const leave = () => {
      q.waiting.splice(q.waiting.indexOf(go), 1);
      reject(aborted());
    };
    if (q.running < defaultWorkerCount()) return go();
    if (first) q.waiting.unshift(go);
    else q.waiting.push(go);
    signal?.addEventListener('abort', leave, { once: true });
  });
}

/** A job: one mesh and what to do with it. */
type Job = Record<string, { positions: Float32Array; states: unknown }>;

/** The job with the arrays of its mesh alone, not of the file they are views into. */
const alone = (job: Job): Job =>
  Object.fromEntries(
    Object.entries(job).map(([kind, m]) => [
      kind,
      {
        ...m,
        positions: ownBuffer(m.positions),
        states:
          m.states instanceof Uint16Array ? ownBuffer(m.states) : m.states,
      },
    ]),
  );

type Msg<T> = { pose?: Pose; done?: T };

const run = <T>(
  job: Job,
  signal?: AbortSignal,
  onPose?: (p: Pose) => void,
  first = false,
): Promise<T> =>
  inTurn(
    () =>
      runWorkerOnce<T, Msg<T>>(makeWorker!(), alone(job), {
        signal,
        onMessage: (d) => {
          if (d.done) return { value: d.done };
          if (d.pose) onPose?.(d.pose);
          return undefined;
        },
      }),
    signal,
    first,
  );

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
  // somebody is looking at this object
  return run<Oriented>({ orient: input }, signal, onPose, true);
}

/** `drawThumbnail` off the main thread. */
export const runThumbnail = (input: ThumbInput): Promise<Uint8ClampedArray> =>
  makeWorker
    ? nextTask().then(() => run<Uint8ClampedArray>({ thumb: input }))
    : Promise.resolve(drawThumbnail(input));

export const orientNow = (input: OrientInput): Oriented => orientJob(input);
