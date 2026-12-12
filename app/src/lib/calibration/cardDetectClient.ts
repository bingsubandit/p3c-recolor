// Run the card detector off the main thread (cardDetect.worker.ts). One worker per call, ended when the call is
// done or cancelled (a cancelled detection really stops). Without Worker support (jsdom, very old browsers)
// the same job runs on the main thread after a macrotask.
//
// `?worker&inline` embeds the worker in the main bundle (blob URL): vite-plugin-singlefile cannot load a
// separate worker file (same as lightmodel/bake.ts).
import DetectWorker from './cardDetect.worker?worker&inline';
import type { CardLayout } from './cardDetect';
import type { Corners } from './cardMeasure';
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
 */
export function detectCardInPhoto(
  photo: DetectPhoto,
  plan: CardLayout,
  opts: { from?: Corners; signal?: AbortSignal } = {},
): Promise<PhotoDetection> {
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
  return new Promise((resolve, reject) => {
    const w = new DetectWorker();
    const end = () => {
      signal?.removeEventListener('abort', onAbort);
      w.terminate();
    };
    const onAbort = () => {
      end();
      reject(aborted());
    };
    signal?.addEventListener('abort', onAbort);
    w.onmessage = (e: MessageEvent<DetectResponse>) => {
      end();
      try {
        resolve(settle(e.data));
      } catch (err) {
        reject(err);
      }
    };
    w.onerror = (e) => {
      end();
      reject(new Error(e.message || 'the card detector could not start'));
    };
    w.postMessage(req);
  });
}
