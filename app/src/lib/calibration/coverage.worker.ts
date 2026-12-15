/// <reference lib="webworker" />
import type { Model } from '../lightmodel/model';
import type { CardPlan } from './card';
import {
  planCoverage,
  type CardCoverage,
  type CoverageStage,
} from './cardCoverage';

export interface CoverageJob {
  model: Model;
  plan: CardPlan;
  accepted: number[];
  stages: CoverageStage[];
}
export type CoverageResult = Partial<Record<CoverageStage, CardCoverage>>;

self.onmessage = (e: MessageEvent<CoverageJob>) => {
  const { model, plan, accepted, stages } = e.data;
  self.postMessage(planCoverage(model, plan, new Set(accepted), { stages }));
};
