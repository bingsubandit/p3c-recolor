/// <reference lib="webworker" />
import {
  orientJob,
  prepareMesh,
  type MeshInput,
  type OrientInput,
} from './job';

self.onmessage = (
  e: MessageEvent<{ prepare: MeshInput } | { orient: OrientInput }>,
) => {
  if ('prepare' in e.data) {
    const p = prepareMesh(e.data.prepare);
    self.postMessage({ done: p }, [p.normals.buffer, p.region.buffer]);
    return;
  }
  const r = orientJob(e.data.orient, (pose) => self.postMessage({ pose }));
  const buffers = [r.cornerTop.buffer, r.positions?.buffer, r.topMask?.buffer];
  self.postMessage(
    { done: r },
    buffers.filter((b): b is ArrayBuffer => !!b),
  );
};
