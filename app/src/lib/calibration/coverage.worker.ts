/// <reference lib="webworker" />
import type { RGB } from '../color';
import type { Model } from '../lightmodel/model';
import type { CardPlan } from './card';
import {
  limitedRows,
  planCoverage,
  type CardCoverage,
  type CoverageStage,
} from './cardCoverage';

export interface CoverageJob {
  model: Model;
  plan: CardPlan;
  accepted: number[];
  stages: CoverageStage[];
  relSe?: [number, RGB][];
  sigmaModel?: number;
}
export type CoverageResult = Partial<Record<CoverageStage, CardCoverage>>;

/** Asks for `limitedRows` alone. */
export type RowsJob = Pick<CoverageJob, 'model' | 'plan'> & { rows: true };

self.onmessage = (e: MessageEvent<CoverageJob | RowsJob>) => {
  if ('rows' in e.data) {
    self.postMessage(limitedRows(e.data.model, e.data.plan));
    return;
  }
  const { model, plan, accepted, stages, relSe, sigmaModel } = e.data;
  self.postMessage(
    planCoverage(model, plan, new Set(accepted), {
      stages,
      ...(relSe ? { relSe: new Map(relSe) } : {}),
      ...(sigmaModel !== undefined ? { sigmaModel } : {}),
    }),
  );
};
