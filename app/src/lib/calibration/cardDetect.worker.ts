/// <reference lib="webworker" />
// Web Worker of the card detector: the UI never freezes while it runs (about 1.3 to 2 s at 12 MP).
import { handleDetectRequest, type DetectRequest } from './cardDetectJob';

self.onmessage = (e: MessageEvent<DetectRequest>) => {
  self.postMessage(handleDetectRequest(e.data));
};
