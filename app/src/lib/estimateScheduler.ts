// Scheduling of the automatic estimate and the background re-bake of the active set's table: when to start, the
// debounce, progress, cancel and the failed state. What is baked, and whether a result still belongs to the
// configuration it started in, is the host's (sets.ts).
//
// Every set starts from the generic, TD-aware estimate (hex + TD through modelFromSet with the generic shared
// terms of genericOptics.ts), made automatically; no calibration print is ever needed. Until the estimate
// has finished the table shows the instant linear mix (quickTable) and the preview is labelled provisional
// (trust.ts). The default CMYKW set ships the same estimate pre-baked (assets/generic_table.json). The
// estimate is stored with the key of the inputs it was computed from (meta.estimateKey) and reused after a
// reload while that key is unchanged; otherwise it restarts. Every write goes through the request tickets
// (rebuildActiveTable: openTicket, ticketValid, applyCalibration's context guard).
import { calPhotonsOverride } from './debug';
import type { BuildTableOptions } from './filaments';

export interface RebakeProgress {
  stage: string;
  frac: number;
}
/** What the preview rests on: `finished` estimate (or a calibration), `provisional` quick preview while it is computed, `simplified` after a failure. */
export type EstimateState = 'finished' | 'provisional' | 'simplified';

/** One estimate run of a set, opened when it starts. */
export interface EstimateJob {
  /** digest of the configuration the run started in */
  digest: string;
  /** bake the table and make it the set's */
  bake(options: BuildTableOptions): Promise<unknown>;
  /** the run's table is in effect for its set */
  done(): void;
  /** whether a failure of the run is one of the active configuration (not a stale or superseded one) */
  current(error: unknown): boolean;
}

export interface EstimateHost {
  /** id of the active set */
  setId(): string;
  /** digest of the active configuration */
  digest(): string;
  /** whether the active set needs no estimate */
  finished(): boolean;
  /** resolves when pending activations have finished (also when one failed) */
  settled(): Promise<unknown>;
  open(setId: string): EstimateJob;
}

declare global {
  interface Window {
    /** test hook: a promise the full estimate waits for before it starts baking */
    __p3cHoldEstimate?: Promise<void>;
  }
}

export function createEstimateScheduler(host: EstimateHost) {
  let rebakeProgress: RebakeProgress | null = null;
  let rebakeDone = 0;
  let rebakeAbort: AbortController | undefined;
  const rebakeListeners = new Set<() => void>();
  const setRebake = (p: RebakeProgress | null, done = false) => {
    rebakeProgress = p;
    if (done) rebakeDone++;
    rebakeListeners.forEach((l) => l());
  };
  const subscribeRebake = (fn: () => void): (() => void) => {
    rebakeListeners.add(fn);
    return () => rebakeListeners.delete(fn);
  };
  /** The running background re-bake (null when idle); a new object on every change. */
  const getRebake = (): RebakeProgress | null => rebakeProgress;
  /** Counts completed background re-bakes: when it changes the colours should be solved again. */
  const getRebakeDone = (): number => rebakeDone;
  const cancelRebake = (): void => {
    clearTimeout(rebakeTimer);
    rebakeTimer = undefined;
    rebakeAbort?.abort();
  };
  /** The configuration whose estimate the user stopped: it stays rough until they try again or change it. */
  let stopped: { setId: string; digest: string } | null = null;
  const isStopped = () =>
    stopped?.setId === host.setId() && stopped.digest === host.digest();
  /** The user's Stop (cancelRebake is also how a configuration change supersedes a run). */
  const stopRebake = (): void => {
    stopped = { setId: host.setId(), digest: host.digest() };
    cancelRebake();
    setRebake(null);
  };
  /** Try a failed or stopped estimate again, now. False when the active set needs none. */
  const retryEstimate = (): boolean => {
    if (host.finished()) return false;
    cancelRebake();
    estimateFailure = null;
    void runRebake(host.setId());
    return true;
  };

  /** A failed estimate, for the configuration (digest) it was started in. */
  let estimateFailure: {
    setId: string;
    digest: string;
    message: string;
  } | null = null;
  /** The estimate in progress: configuration it belongs to and its completion. */
  let estimateRun: {
    setId: string;
    digest: string;
    done: Promise<void>;
  } | null = null;
  /** Start estimates by themselves (browser: where workers exist). Tests switch it with configureEstimate. */
  let autoEstimate = typeof Worker !== 'undefined';
  let estimateOptions: BuildTableOptions = {};
  let estimateDelayMs = 1500;
  /** Test hook: switch the automatic start, set its debounce and the build options (photons, workers, ...) the estimate uses. */
  function configureEstimate(c: {
    auto?: boolean;
    delayMs?: number;
    options?: BuildTableOptions;
  }): void {
    if (c.auto !== undefined) autoEstimate = c.auto;
    if (c.delayMs !== undefined) estimateDelayMs = c.delayMs;
    if (c.options) estimateOptions = c.options;
  }

  /** `finished`, `provisional` (quick preview, estimate pending or running) or `simplified` (the estimate failed). */
  function getEstimateState(): EstimateState {
    const f = estimateFailure;
    if (f && f.setId === host.setId() && f.digest === host.digest())
      return 'simplified';
    if (host.finished()) return 'finished';
    return isStopped() ? 'simplified' : 'provisional';
  }
  /** The message of the failed estimate of the active configuration, if any. */
  const getEstimateFailure = (): string | null =>
    getEstimateState() === 'simplified'
      ? (estimateFailure?.message ?? null)
      : null;
  /** Start the automatic estimate of the active set unless it is finished, running for this configuration, or failed for it. */
  function ensureEstimate(delayMs = estimateDelayMs): void {
    const setId = host.setId();
    if (!autoEstimate || host.finished()) return;
    const digest = host.digest();
    if (estimateRun?.digest === digest && estimateRun.setId === setId) return;
    if (estimateFailure?.digest === digest && estimateFailure.setId === setId)
      return;
    if (isStopped()) return;
    scheduleRebake(setId, delayMs);
  }

  /**
   * Finish the estimate the active configuration needs (export calls this): joins the estimate that is running
   * (from `ensureEstimate`), or starts one now, and waits for the whole table. Resolves with the state afterwards:
   * `finished`, or `simplified` when the estimate failed (the quick preview stays and the caller must say so).
   * Aborting `signal` stops the waiting (the estimate itself carries on) and rejects with an AbortError.
   */
  async function finishEstimate(signal?: AbortSignal): Promise<EstimateState> {
    const aborted = () => new DOMException('Export cancelled', 'AbortError');
    const until = (p: Promise<void> | undefined) =>
      !p || !signal
        ? p
        : new Promise<void>((res, rej) => {
            signal.addEventListener('abort', () => rej(aborted()), {
              once: true,
            });
            p.then(res, rej);
          });
    for (let i = 0; i < 4; i++) {
      if (signal?.aborted) throw aborted();
      await host.settled();
      const setId = host.setId();
      if (host.finished()) return 'finished';
      const digest = host.digest();
      if (estimateFailure?.digest === digest && estimateFailure.setId === setId)
        return 'simplified';
      if (!(estimateRun?.digest === digest && estimateRun.setId === setId)) {
        clearTimeout(rebakeTimer);
        rebakeTimer = undefined;
        void runRebake(setId);
      }
      await until(estimateRun?.done);
    }
    return getEstimateState();
  }

  let rebakeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Re-bake the active set's table shortly after the last edit (the debounce keeps typing from restarting it). */
  function scheduleRebake(setId: string, delayMs = estimateDelayMs): void {
    clearTimeout(rebakeTimer);
    rebakeAbort?.abort();
    if (!autoEstimate) return;
    rebakeTimer = setTimeout(() => {
      rebakeTimer = undefined;
      if (host.setId() === setId) void runRebake(setId);
    }, delayMs);
    rebakeListeners.forEach((l) => l());
  }

  function runRebake(setId: string): Promise<void> {
    stopped = null;
    const job = host.open(setId);
    const outcome = doRebake(setId, job);
    const done = outcome.then(() => {});
    const run = { setId, digest: job.digest, done };
    estimateRun = run;
    void outcome.then((superseded) => {
      if (estimateRun !== run) return;
      estimateRun = null;
      rebakeListeners.forEach((l) => l());
      // the run was still registered while its configuration was activated again, so nothing else was started
      if (superseded) ensureEstimate();
    });
    return done;
  }

  /** True when the run's result was dropped without anyone here having cancelled it. */
  async function doRebake(setId: string, job: EstimateJob): Promise<boolean> {
    const ac = new AbortController();
    rebakeAbort = ac;
    const OPTICS = 0.15;
    setRebake({ stage: 'Preparing optics', frac: 0 });
    try {
      const low = calPhotonsOverride(); // ?calphotons=N: a quick, noisy estimate for end-to-end runs
      // end-to-end hook: hold the full estimate until the test releases it (an export waits for it)
      if (typeof window !== 'undefined' && window.__p3cHoldEstimate)
        await window.__p3cHoldEstimate;
      await job.bake({
        ...(low ? { photons: low } : {}),
        ...estimateOptions,
        signal: ac.signal,
        onOptics: (d, t) =>
          setRebake({ stage: 'Preparing optics', frac: (OPTICS * d) / t }),
        onProgress: (d, t) =>
          setRebake({ stage: 'Baking', frac: OPTICS + ((1 - OPTICS) * d) / t }),
      });
      if (ac.signal.aborted || host.setId() !== setId) return false;
      job.done();
      estimateFailure = null;
      setRebake(null, true);
    } catch (e) {
      // cancelled or superseded: not a failure. A real failure is disclosed against the configuration it
      // started in (only while that is still the active one); the quick preview stays, labelled simplified
      const er = e as Error;
      if (ac.signal.aborted) return false;
      if (er.name === 'AbortError' || !job.current(e)) return true;
      estimateFailure = {
        setId,
        digest: job.digest,
        message: er.message || 'the estimate failed',
      };
    } finally {
      if (rebakeAbort === ac) {
        rebakeAbort = undefined;
        if (rebakeProgress) setRebake(null);
      } else rebakeListeners.forEach((l) => l());
    }
    return false;
  }

  /** Test hook: forget the running and the failed estimate. */
  const reset = (): void => {
    cancelRebake();
    estimateFailure = null;
    estimateRun = null;
    stopped = null;
  };

  return {
    subscribeRebake,
    getRebake,
    getRebakeDone,
    cancelRebake,
    stopRebake,
    retryEstimate,
    configureEstimate,
    getEstimateState,
    getEstimateFailure,
    ensureEstimate,
    finishEstimate,
    reset,
  };
}
