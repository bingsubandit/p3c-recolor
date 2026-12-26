/// <reference lib="webworker" />
import { modelsFor, type EstimateJob } from './estimates';

self.onmessage = async (e: MessageEvent<EstimateJob[]>) => {
  const models = await modelsFor(e.data, (frac) => self.postMessage({ frac }));
  self.postMessage({ models });
};
