/// <reference lib="webworker" />
// Web Worker for the stored pictures of calibration photos, so that the page never waits for it.
import type { PictureJob } from './photos';
import { encodeCut } from './pictureCodec';
import { shrinkPicture } from './smallPicture';

self.onmessage = (e: MessageEvent<PictureJob>) => {
  const job = e.data;
  ('cut' in job
    ? encodeCut(job.cut)
    : shrinkPicture(job.shrink, job.pxPerMm)
  ).then(
    (done) => self.postMessage({ done }),
    (error: unknown) => self.postMessage({ error: String(error) }),
  );
};
