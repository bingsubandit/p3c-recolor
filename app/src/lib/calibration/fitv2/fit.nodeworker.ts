// Worker thread of the node pool (tests, scripts): same protocol as fit.worker.ts over worker_threads.
import { parentPort } from 'node:worker_threads';
import { evalRequest, type WorkerJob, type WorkerReply } from './evalcore';

parentPort!.on('message', (job: WorkerJob) => {
  parentPort!.postMessage({
    id: job.id,
    results: evalRequest(job.req),
  } satisfies WorkerReply);
});
