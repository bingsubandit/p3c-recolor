import { runConvertJob, type ConvertJob } from './convertJob';

self.onmessage = (e: MessageEvent<ConvertJob>) => {
  try {
    self.postMessage({ done: runConvertJob(e.data) });
  } catch (err) {
    self.postMessage({ error: (err as Error).message });
  }
};
