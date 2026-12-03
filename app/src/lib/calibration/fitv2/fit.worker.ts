/// <reference lib="webworker" />
import { evalRequest, type WorkerJob, type WorkerReply } from './evalcore';

self.onmessage = (e: MessageEvent<WorkerJob>) => {
  const { id, req } = e.data;
  self.postMessage({ id, results: evalRequest(req) } satisfies WorkerReply);
};
