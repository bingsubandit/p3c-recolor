/// <reference lib="webworker" />
import { convertFit, type Conversion } from './sharedTermsConvert';

self.onmessage = (e: MessageEvent<Conversion>) => {
  self.postMessage(convertFit(e.data));
};
