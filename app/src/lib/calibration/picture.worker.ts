/// <reference lib="webworker" />
// Web Worker that packs the stored picture of a calibration photo, so that the page never waits for it.
import { encodeCut, type Cut } from './pictureCodec';

self.onmessage = (e: MessageEvent<Cut>) => {
  encodeCut(e.data).then(
    (region) => self.postMessage({ region }),
    (error: unknown) => self.postMessage({ error: String(error) }),
  );
};
