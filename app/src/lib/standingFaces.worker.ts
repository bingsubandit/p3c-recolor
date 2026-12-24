/// <reference lib="webworker" />
import { standingFaces } from './standingFaces';

self.onmessage = (e: MessageEvent<Float32Array>) => {
  self.postMessage(standingFaces(e.data));
};
