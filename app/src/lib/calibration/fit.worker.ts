/// <reference lib="webworker" />
import {
  fitAll,
  type FitOptions,
  type FitResult,
  type Observation,
} from '../lightmodel/calibrate';
import {
  modelFromSnapshot,
  type MaterialSnapshot,
} from '../lightmodel/material';

export interface FitJob {
  /** 1A M4: the immutable snapshot, structured-cloned; the worker rebuilds the Model from it */
  snapshot: MaterialSnapshot;
  obs: Observation[];
  opts: Omit<FitOptions, 'onProgress'>;
}
export type FitMessage =
  | { type: 'progress'; fraction: number; objective: number }
  | { type: 'done'; result: FitResult };

self.onmessage = (e: MessageEvent<FitJob>) => {
  const { snapshot, obs, opts } = e.data;
  const result = fitAll(modelFromSnapshot(snapshot), obs, {
    ...opts,
    onProgress: (fraction, objective) =>
      self.postMessage({ type: 'progress', fraction, objective } as FitMessage),
  });
  self.postMessage({ type: 'done', result } as FitMessage);
};
