/// <reference lib="webworker" />
// Web Worker of the card finder. It either runs one whole search (`find`) or one of its coarse searches for
// another worker's search (`seeds`).
import { runSeedJob } from './cardDetectV2';
import { findSteps, runFind } from './cardFinder';
import type { FinderRequest, FinderResponse } from './cardFinderClient';

const post = (r: FinderResponse) => self.postMessage(r);
let resume: ReturnType<typeof runFind>['resume'] | undefined;

self.onmessage = (e: MessageEvent<FinderRequest>) => {
  const m = e.data;
  try {
    if (m.kind === 'seeds')
      return post({ kind: 'seeds', seeds: runSeedJob(m.job) });
    if (m.kind === 'seeded') return resume?.(m.seeds);
    ({ resume } = runFind(findSteps(m.photo, m.layout, m.from, m.f35), {
      progress: (fraction) => post({ kind: 'progress', fraction }),
      done: (detection) => post({ kind: 'done', detection }),
      farm: m.farm ? (step) => post({ kind: 'jobs', step }) : undefined,
    }));
    resume();
  } catch (err) {
    post({ kind: 'error', error: (err as Error).message ?? String(err) });
  }
};
