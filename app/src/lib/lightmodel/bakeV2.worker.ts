/// <reference lib="webworker" />
import {
  runBakeJobV2,
  type BakeJobPayloadV2,
  type BakeJobResultV2,
} from './bakeCoreV2';

export type BakeJobV2 = BakeJobPayloadV2 & { id: number };
export type BakeJobV2Result = BakeJobResultV2 & { id: number };

self.onmessage = (e: MessageEvent<BakeJobV2>) => {
  const { id, ...job } = e.data;
  self.postMessage({ id, ...runBakeJobV2(job) } satisfies BakeJobV2Result);
};
