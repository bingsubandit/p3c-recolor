// Node pool over worker_threads (tests, scripts, benchmarks). The worker file is TypeScript, loaded with tsx.
// Nothing here is evaluated in the browser: the node modules are imported by variable specifier at run time.
import { workerPool, type EvalPool, type PoolWorker } from './pool';

export async function nodeWorkerPool(
  size: number,
  chunk = 1,
): Promise<EvalPool> {
  const wt = 'node:worker_threads';
  const { Worker } = (await import(
    /* @vite-ignore */ wt
  )) as typeof import('node:worker_threads');
  const name = './fit.nodeworker.ts';
  const url = new URL(name, import.meta.url);
  return workerPool(
    () => {
      const w = new Worker(url, { execArgv: ['--import', 'tsx'] });
      let cb: ((r: never) => void) | undefined;
      let eb: ((e: unknown) => void) | undefined;
      w.on('message', (r) => cb?.(r as never));
      w.on('error', (e) => eb?.(e));
      const pw: PoolWorker = {
        post: (job) => w.postMessage(job),
        onReply: (c, e) => {
          cb = c as never;
          eb = e;
        },
        terminate: () => void w.terminate(),
      };
      return pw;
    },
    size,
    chunk,
  );
}
