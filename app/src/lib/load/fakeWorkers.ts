// Test helper: the load workers' jobs run on this thread, with messages copied and transferred as between threads
// (the worker files themselves are run by the end-to-end tests). A held worker replies only when the test says so.
import { buffersOf } from './buffers';
import { runLoadJob, type LoadJob, type LoadError } from './job';
import type { LoadWorkers } from './run';
import { readThreemfJob } from './threemfJob';

export class FakeWorker {
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  /** run the job and reply (a held worker waits for this) */
  release = () => {};
  job: (data: unknown) => Promise<unknown>;
  held: boolean;
  constructor(job: (data: unknown) => Promise<unknown>, held: boolean) {
    this.job = job;
    this.held = held;
  }
  postMessage(message: unknown, transfer: ArrayBuffer[] = []) {
    const data = structuredClone(message, { transfer });
    const reply = (r: unknown, t: ArrayBuffer[] = []) => {
      const copy = structuredClone(r, { transfer: t });
      if (!this.terminated) this.onmessage?.({ data: copy });
    };
    this.release = () =>
      void this.job(data).then(
        (done) => reply({ done }, buffersOf(done)),
        (e: LoadError) => reply({ error: e.message, stage: e.stage }),
      );
    if (!this.held) this.release();
  }
  terminate() {
    this.terminated = true;
  }
}

export function fakeWorkers(): {
  workers: LoadWorkers;
  all: FakeWorker[];
  /** workers made from now on reply only on `release` */
  hold(on: boolean): void;
} {
  const all: FakeWorker[] = [];
  let held = false;
  const make =
    (job: (data: unknown) => Promise<unknown>) =>
    () => {
      const w = new FakeWorker(job, held);
      all.push(w);
      return w as unknown as Worker;
    };
  return {
    workers: {
      threemf: make((d) => readThreemfJob(d as ArrayBuffer)),
      textured: make((d) => runLoadJob(d as LoadJob)),
    },
    all,
    hold: (on) => (held = on),
  };
}
