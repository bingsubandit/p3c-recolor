/// <reference lib="webworker" />
import type { RereadJob } from './recalcWork';
import { rereadShot } from './reread';

self.onmessage = async (e: MessageEvent<RereadJob>) => {
  const { picture, shot, plan, bases } = e.data;
  // rereadShot answers undefined for a picture it cannot use; anything else reaches the page as a worker error
  self.postMessage({ nubs: await rereadShot(picture, shot, plan, bases) });
};
