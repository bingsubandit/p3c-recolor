/// <reference lib="webworker" />
import { runExport, type ExportJob } from './exportCore';

self.onmessage = (e: MessageEvent<ExportJob>) => {
  runExport(e.data).then(
    (done) => self.postMessage({ done }, [done.bytes.buffer]),
    (error: unknown) =>
      self.postMessage({
        error: (error as { message?: string })?.message ?? String(error),
      }),
  );
};
