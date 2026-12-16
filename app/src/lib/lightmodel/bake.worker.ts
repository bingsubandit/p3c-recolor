/// <reference lib="webworker" />
import { runBakeJob, type BakeJob, type BakeJobResult } from './bakeCore';

export type { BakeJob, BakeJobResult };

self.onmessage = (e: MessageEvent<BakeJob>) => {
  self.postMessage(runBakeJob(e.data));
};
