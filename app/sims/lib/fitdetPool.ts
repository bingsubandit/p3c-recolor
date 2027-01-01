// D's rows on worker threads, through its `solveRows` option. A row job is plain data and `solveRow` is pure, and the
// results are placed by index, so the fit is the same byte for byte on any number of workers.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type {
  RowJob,
  RowResult,
  RowSolver,
} from '../../src/lib/lightmodel/detfit/rows';

interface Reply {
  id: number;
  result?: RowResult;
  error?: string;
}

export function rowPool(size = availableParallelism()): {
  solve: RowSolver;
  close: () => Promise<void>;
} {
  const workers = Array.from(
    { length: size },
    () =>
      new Worker(new URL('./fitdetWorker.mjs', import.meta.url), {
        execArgv: [],
      }),
  );
  const solve = (jobs: RowJob[]) =>
    new Promise<RowResult[]>((done, fail) => {
      const results = new Array<RowResult>(jobs.length);
      let next = 0;
      let left = jobs.length;
      const feed = (w: Worker) => {
        if (next === jobs.length) return;
        const id = next++;
        w.postMessage({ id, job: jobs[id] });
      };
      if (!left) done(results);
      for (const w of workers) {
        w.removeAllListeners('message');
        w.removeAllListeners('error');
        w.on('error', fail);
        w.on('message', ({ id, result, error }: Reply) => {
          if (!result) return fail(new Error(error));
          results[id] = result;
          if (--left === 0) done(results);
          else feed(w);
        });
        feed(w);
      }
    });
  return {
    solve,
    close: async () => {
      await Promise.all(workers.map((w) => w.terminate()));
    },
  };
}
