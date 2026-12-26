/// <reference lib="webworker" />
// A worker of its own for 3MF files: it starts in a fraction of the time of the one with the texture loaders.
import { buffersOf } from './buffers';
import { readThreemfJob } from './threemfJob';

self.onmessage = (e: MessageEvent<ArrayBuffer>) => {
  readThreemfJob(e.data).then(
    (done) => self.postMessage({ done }, buffersOf(done)),
    (error: unknown) =>
      self.postMessage({
        error: (error as { message?: string })?.message ?? String(error),
      }),
  );
};
