// Run the card detector off the main thread (cardDetect.worker.ts). One worker per call, ended when the call is
// done or cancelled (a cancelled detection really stops). Without Worker support (jsdom, very old browsers)
// the same job runs on the main thread after a macrotask.
//
// `?worker&inline` embeds the worker in the main bundle (blob URL): vite-plugin-singlefile cannot load a
// separate worker file (same as lightmodel/bake.ts).
import { runWorkerOnce } from '../workers';
import DetectWorker from './cardDetect.worker?worker&inline';
import type { CardLayout } from './cardDetect';
import { findCardInPhoto, type FindOptions } from './cardFinderClient';
import { cardFinderV2 } from './stages';
import {
  handleDetectRequest,
  layoutOf,
  type DetectPhoto,
  type DetectRequest,
  type DetectResponse,
  type PhotoDetection,
} from './cardDetectJob';

let nextId = 1;

/**
 * Find the card in `photo`, or (with `from`) re-run the fine alignment from those corners. Corners in and out
 * are in the app's pixel convention (see cardDetectJob.ts). Rejects with an AbortError when `signal` aborts.
 * With the switch of the next finder on (stages.ts) it is that one, which also reports `onProgress`.
 */
export function detectCardInPhoto(
  photo: DetectPhoto,
  plan: CardLayout,
  opts: FindOptions = {},
): Promise<PhotoDetection> {
  if (cardFinderV2()) return findCardInPhoto(photo, plan, opts);
  const req: DetectRequest = {
    id: nextId++,
    photo: { width: photo.width, height: photo.height, data: photo.data },
    layout: layoutOf(plan),
    from: opts.from,
  };
  const aborted = () => new DOMException('aborted', 'AbortError');
  const { signal } = opts;
  if (signal?.aborted) return Promise.reject(aborted());
  const settle = (res: DetectResponse): PhotoDetection => {
    if (!res.ok) throw new Error(res.error);
    return res.detection;
  };
  if (typeof Worker === 'undefined')
    return new Promise((resolve, reject) =>
      setTimeout(() => {
        if (signal?.aborted) return reject(aborted());
        try {
          resolve(settle(handleDetectRequest(req)));
        } catch (e) {
          reject(e);
        }
      }, 0),
    );
  return runWorkerOnce<PhotoDetection, DetectResponse>(
    new DetectWorker(),
    req,
    {
      signal,
      onMessage: (r) => ({ value: settle(r) }),
      onError: (e) =>
        new Error(e.message || 'the card detector could not start'),
    },
  );
}
