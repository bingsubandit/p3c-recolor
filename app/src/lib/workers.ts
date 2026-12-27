/**
 * Worker count for the page's own pools: the hardware threads minus `reserve` (default 1, the UI thread), at least 1,
 * at most `cap`. The default cap of 8 is an assumption, not a measurement: the bake and fit jobs are split into chunks
 * and more than 8 workers was never tried, so it bounds memory (one model snapshot per worker) rather than being a
 * measured scaling limit. Where `navigator` is missing (tests, node) 4 threads are assumed.
 */
export function defaultWorkerCount(reserve = 1, cap = 8): number {
  const hw =
    typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(cap, hw - reserve));
}

export interface RunWorkerOptions<Msg, Out> {
  signal?: AbortSignal;
  /** Buffers of the job that are given to the worker instead of copied. */
  transfer?: Transferable[];
  /** Handle one message: return `{ value }` to finish the job, undefined to keep waiting (progress). Default: the first message is the result. A throw rejects. */
  onMessage?: (data: Msg) => { value: Out } | undefined;
  /** The rejection for a worker error event. Default: the event's error or a new Error(message). */
  onError?: (e: ErrorEvent) => unknown;
}

/**
 * Run a one-shot job on `w`: post `job`, resolve with the result message, terminate the worker on every outcome
 * (result, error, abort) and remove the abort listener when the job ends, so a signal that outlives the job (and
 * aborts later) does nothing.
 */
export function runWorkerOnce<Out, Msg = Out>(
  w: Worker,
  job: unknown,
  { signal, transfer, onMessage, onError }: RunWorkerOptions<Msg, Out> = {},
): Promise<Out> {
  return new Promise<Out>((resolve, reject) => {
    const end = () => {
      signal?.removeEventListener('abort', onAbort);
      w.terminate();
    };
    const onAbort = () => {
      end();
      reject(new DOMException('aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort);
    w.onmessage = (e: MessageEvent<Msg>) => {
      let r: { value: Out } | undefined;
      try {
        r = onMessage ? onMessage(e.data) : { value: e.data as unknown as Out };
      } catch (err) {
        end();
        reject(err);
        return;
      }
      if (!r) return;
      end();
      resolve(r.value);
    };
    w.onerror = (e) => {
      end();
      reject(onError ? onError(e) : (e.error ?? new Error(e.message)));
    };
    if (transfer) w.postMessage(job, transfer);
    else w.postMessage(job);
  });
}

/** A view of part of a larger buffer, as a copy of that part: a message copies the whole buffer behind a view. */
export const ownBuffer = <T extends Float32Array | Uint16Array>(a: T): T =>
  a.byteLength === a.buffer.byteLength ? a : (a.slice() as T);
