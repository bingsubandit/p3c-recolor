/// <reference lib="webworker" />
import { buffersOf } from './buffers';
import { LoadError, runLoadJob, type LoadJob } from './job';

self.onmessage = (e: MessageEvent<LoadJob>) => {
  const job = e.data;
  // three's FBXLoader reads the window's size to make the file's cameras, which are dropped afterwards
  if (job.kind === 'textured')
    Object.assign(globalThis, { window: { innerWidth: 1, innerHeight: 1 } });
  runLoadJob(job).then(
    (done) => self.postMessage({ done }, buffersOf(done)),
    (error: unknown) =>
      self.postMessage({
        error: (error as { message?: string })?.message ?? String(error),
        stage: (error as Partial<LoadError>)?.stage,
        missing: (error as Partial<LoadError>)?.missing,
      }),
  );
};
