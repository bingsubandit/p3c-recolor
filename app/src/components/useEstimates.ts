import { useEffect, useState } from 'react';
import type { CardPlan } from '../lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../lib/calibration/cardCoverageRun';
import type { MeasuredNub } from '../lib/calibration/measure';
import * as Sets from '../lib/sets';

/**
 * The filaments a calibration from these readings would leave as estimates: the coverage the run itself starts
 * with, asked for while the photos are still open. Only where it can run in a worker.
 */
export function useEstimates(
  on: boolean,
  plan: CardPlan,
  measured: readonly MeasuredNub[],
  accepted: ReadonlySet<number>,
): { names?: string[]; checking: boolean } {
  const run = on && typeof Worker !== 'undefined';
  const [done, setDone] = useState<{ of: unknown; names: string[] }>();
  useEffect(() => {
    if (!run) return;
    const stop = new AbortController();
    void (async () => {
      const coverage = await runCoverage(
        await cleanEstimate(Sets.activeSet(), stop.signal),
        plan,
        accepted,
        ['accepted'],
        stop.signal,
        { relSe: readingSes(measured.filter((m) => accepted.has(m.index))) },
      );
      if (!stop.signal.aborted)
        setDone({
          of: accepted,
          names: coverage
            .accepted!.materials.filter((m) => m.state !== 'calibrated')
            .map((m) => m.name),
        });
    })().catch(() => {
      // the run says what went wrong; until then only the unread patches recommend a photo
      if (!stop.signal.aborted) setDone({ of: accepted, names: [] });
    });
    return () => stop.abort();
  }, [run, plan, measured, accepted]);
  const current = run && done?.of === accepted ? done.names : undefined;
  return { names: current, checking: run && !current };
}
