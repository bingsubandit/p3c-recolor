/// <reference lib="webworker" />
import { modelsFor, type EstimateJob } from './estimates';

self.onmessage = async (e: MessageEvent<EstimateJob[]>) => {
  // a rejection here would not reach the page's onerror: it is posted
  try {
    const models = await modelsFor(e.data, (frac) =>
      self.postMessage({ frac }),
    );
    self.postMessage({ models });
  } catch (err) {
    self.postMessage({ error: (err as Error).message });
  }
};
