/// <reference lib="webworker" />
import {
  fitAll,
  type FitOptions,
  type FitResult,
  type Observation,
} from '../lightmodel/calibrate';
import type { Model } from '../lightmodel/model';

export interface FitJob {
  model: Model;
  obs: Observation[];
  opts: Omit<FitOptions, 'onProgress'>;
}
export type FitMessage =
  | { type: 'progress'; fraction: number; objective: number }
  | { type: 'done'; result: FitResult };

self.onmessage = (e: MessageEvent<FitJob>) => {
  const { model, obs, opts } = e.data;
  const result = fitAll(model, obs, {
    ...opts,
    onProgress: (fraction, objective) =>
      self.postMessage({ type: 'progress', fraction, objective } as FitMessage),
  });
  self.postMessage({ type: 'done', result } as FitMessage);
};
