// Worker pools for the fit (WS7). An EvalPool splits one EvalRequest into chunks, runs them on its workers and
// returns the results in item order, so the answer never depends on scheduling.
import type { KernelBackend } from '../../lightmodel/v2/backend';
import {
  evalRequest,
  evalRequestBatch,
  type EvalItemResult,
  type EvalRequest,
  type WorkerJob,
  type WorkerReply,
} from './evalcore';

export interface EvalPool {
  readonly size: number;
  run(req: EvalRequest, signal?: AbortSignal): Promise<EvalItemResult[]>;
  close(): void;
}

/** A thread-like worker: Worker in the browser, worker_threads.Worker in node. */
export interface PoolWorker {
  post(job: WorkerJob): void;
  onReply(cb: (r: WorkerReply) => void, onError: (e: unknown) => void): void;
  terminate(): void;
}

/** Number of items per chunk: a few chunks per worker keeps them busy to the end. */
const chunkSize = (n: number, workers: number) =>
  Math.max(1, Math.ceil(n / (workers * 3)));

/** `chunk` fixes the items per message (1 balances heavy items best); default: a few chunks per worker. */
export function workerPool(
  make: () => PoolWorker,
  size: number,
  chunk?: number,
): EvalPool {
  const workers: PoolWorker[] = [];
  let seq = 0;
  return {
    size,
    run(req, signal) {
      const items = req.items;
      const out: EvalItemResult[] = new Array(items.length);
      const cs = chunk ?? chunkSize(items.length, size);
      const chunks: [number, number][] = [];
      for (let i = 0; i < items.length; i += cs)
        chunks.push([i, Math.min(items.length, i + cs)]);
      while (workers.length < Math.min(size, chunks.length))
        workers.push(make());
      return new Promise<EvalItemResult[]>((resolve, reject) => {
        let next = 0;
        let pending = 0;
        let failed = false;
        const fail = (e: unknown) => {
          if (failed) return;
          failed = true;
          reject(e);
        };
        const feed = (w: PoolWorker) => {
          if (failed) return;
          if (signal?.aborted)
            return fail(new DOMException('aborted', 'AbortError'));
          if (next >= chunks.length) return;
          const [a, b] = chunks[next++];
          const id = seq++;
          pending++;
          w.onReply(
            (r) => {
              if (r.id !== id) return;
              r.results.forEach((x, i) => (out[a + i] = x));
              pending--;
              if (next >= chunks.length && pending === 0) resolve(out);
              else feed(w);
            },
            (e) => fail(e),
          );
          w.post({
            id,
            req: { ...req, items: items.slice(a, b) },
          });
        };
        if (!chunks.length) return resolve(out);
        for (const w of workers) feed(w);
      });
    },
    close() {
      workers.forEach((w) => w.terminate());
      workers.length = 0;
    },
  };
}

/** Runs everything on the calling thread (node without workers, tests, fallback). */
export function inThreadPool(): EvalPool {
  return {
    size: 1,
    run: async (req, signal) => {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return evalRequest(req);
    },
    close() {},
  };
}

/**
 * Photon-kernel requests (kinds 'mc' and 'tail') run through `backend` on the calling thread, whole batches at once; the
 * kinds without a photon kernel (adding-doubling, cell solver: always CPU) go to `other`. Results keep item order.
 */
export function backendPool(backend: KernelBackend, other: EvalPool): EvalPool {
  return {
    size: other.size,
    run: async (req, signal) => {
      if (req.kind === 'ad' || req.kind === 'cell')
        return other.run(req, signal);
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return evalRequestBatch(req, backend);
    },
    close: () => other.close(),
  };
}
