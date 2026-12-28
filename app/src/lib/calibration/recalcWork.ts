// The heavy synchronous parts of a recalculation, off the page's thread.
import { runWorkerOnce } from '../workers';
import type { RGB } from '../color';
import type { CardPlan } from './card';
import type { MeasuredNub } from './measure';
import type { ShotFacts, StoredPicture } from './photos';
import { rereadShot } from './reread';
import RereadWorker from './reread.worker?worker&inline';

export interface RereadJob {
  picture: StoredPicture;
  shot: ShotFacts;
  plan: CardPlan;
  bases: { whiteBase?: RGB; blackBase?: RGB };
}

/** `rereadShot` in a worker; on the main thread where there are none (node, jsdom). */
export async function rereadAway(
  job: RereadJob,
  signal?: AbortSignal,
): Promise<MeasuredNub[] | undefined> {
  if (typeof Worker === 'undefined')
    return rereadShot(job.picture, job.shot, job.plan, job.bases);
  return (
    await runWorkerOnce<{ nubs?: MeasuredNub[] }>(new RereadWorker(), job, {
      signal,
    })
  ).nubs;
}
