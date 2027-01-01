// Run the card finder off the main thread. Its coarse searches are independent, so with more than one hardware
// thread they run in workers of their own; the result is the same either way. Without Worker support (jsdom)
// everything runs here after a macrotask.
import { defaultWorkerCount } from '../workers';
import FinderWorker from './cardFinder.worker?worker&inline';
import type { CardLayout } from './cardDetect';
import type { Corners } from './cardMeasure';
import {
  layoutOf,
  type DetectPhoto,
  type PhotoDetection,
} from './cardDetectJob';
import type { CardStep, Seeded, SeedJob } from './cardDetectV2';
import { findSteps, runFind } from './cardFinder';

export type FinderRequest =
  | {
      kind: 'find';
      photo: DetectPhoto;
      layout: CardLayout;
      from?: Corners;
      f35?: number;
      /** hand the coarse searches back instead of running them */
      farm: boolean;
    }
  | { kind: 'seeds'; job: SeedJob }
  | { kind: 'seeded'; seeds: Seeded[][] };
export type FinderResponse =
  | { kind: 'progress'; fraction: number }
  | { kind: 'jobs'; step: CardStep }
  | { kind: 'seeds'; seeds: Seeded[] }
  | { kind: 'done'; detection: PhotoDetection }
  | { kind: 'error'; error: string };

export interface FindOptions {
  from?: Corners;
  /** the photo's EXIF FocalLengthIn35mmFilm, mm */
  f35?: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

/**
 * Helpers: one fewer than the hardware threads, but two on two threads, where the finder's own worker sleeps while they
 * search (measured faster; one thread more on four gained nothing measurable and costs memory). One thread: none. A
 * helper holds its own copy of one coarse picture (at most 480 px on the long side) and of the frame rotated from it;
 * more than four are not worth their memory on a phone.
 */
const MAX_HELPERS = 4;

const aborted = () => new DOMException('aborted', 'AbortError');

/**
 * Find the card in `photo`, or (with `from`) re-run the fine alignment from those corners. Corners in and out are in
 * the app's pixel convention (see cardDetectJob.ts). Rejects with an AbortError when `signal` aborts.
 */
export function detectCardInPhoto(
  photo: DetectPhoto,
  plan: CardLayout,
  { from, f35, signal, onProgress }: FindOptions = {},
): Promise<PhotoDetection> {
  if (signal?.aborted) return Promise.reject(aborted());
  const request = {
    photo: { width: photo.width, height: photo.height, data: photo.data },
    layout: layoutOf(plan),
    from,
    f35,
  };
  if (typeof Worker === 'undefined')
    return new Promise((resolve, reject) =>
      setTimeout(() => {
        if (signal?.aborted) return reject(aborted());
        try {
          runFind(findSteps(request.photo, request.layout, from, f35), {
            progress: (f) => onProgress?.(f),
            done: resolve,
          }).resume();
        } catch (e) {
          reject(e);
        }
      }, 0),
    );
  return new Promise((resolve, reject) => {
    const spare = defaultWorkerCount(1, MAX_HELPERS);
    const count = spare > 1 ? spare : defaultWorkerCount(0, 2);
    const main = new FinderWorker();
    const helpers: Worker[] = [];
    const end = () => {
      signal?.removeEventListener('abort', onAbort);
      for (const w of [main, ...helpers]) w.terminate();
    };
    const fail = (why: unknown) => {
      end();
      reject(why);
    };
    const onAbort = () => fail(aborted());
    signal?.addEventListener('abort', onAbort);
    const onError = (e: ErrorEvent) =>
      fail(new Error(e.message || 'the card detector could not start'));
    const send = (w: Worker, m: FinderRequest) => w.postMessage(m);
    /** the jobs of one step over the helpers, the results in the jobs' order */
    const farm = ({ progress, to, jobs = [] }: CardStep) => {
      while (helpers.length < Math.min(count, jobs.length)) {
        const w = new FinderWorker();
        w.onerror = onError;
        helpers.push(w);
      }
      const seeds: Seeded[][] = [];
      let next = 0,
        left = jobs.length;
      const give = (w: Worker) => {
        const at = next++;
        if (at >= jobs.length) return;
        w.onmessage = (e: MessageEvent<FinderResponse>) => {
          const r = e.data;
          if (r.kind === 'error') return fail(new Error(r.error));
          if (r.kind !== 'seeds') return;
          seeds[at] = r.seeds;
          left--;
          onProgress?.(to - ((to - progress) * left) / jobs.length);
          if (left) give(w);
          else send(main, { kind: 'seeded', seeds });
        };
        send(w, { kind: 'seeds', job: jobs[at] });
      };
      helpers.forEach(give);
    };
    main.onerror = onError;
    main.onmessage = (e: MessageEvent<FinderResponse>) => {
      const r = e.data;
      if (r.kind === 'progress') onProgress?.(r.fraction);
      else if (r.kind === 'jobs') farm(r.step);
      else if (r.kind === 'error') fail(new Error(r.error));
      else if (r.kind === 'done') {
        end();
        resolve(r.detection);
      }
    };
    send(main, { kind: 'find', ...request, farm: count > 1 });
  });
}
