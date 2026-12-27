/// <reference lib="webworker" />
import {
  orientJob,
  prepareMesh,
  type MeshInput,
  type OrientInput,
} from './job';
import { drawThumbnail, type ThumbInput } from '../thumbnail';

self.onmessage = (
  e: MessageEvent<
    { prepare: MeshInput } | { orient: OrientInput } | { thumb: ThumbInput }
  >,
) => {
  if ('thumb' in e.data) {
    const pixels = drawThumbnail(e.data.thumb);
    self.postMessage({ done: pixels }, [pixels.buffer]);
    return;
  }
  if ('prepare' in e.data) {
    const p = prepareMesh(e.data.prepare);
    self.postMessage({ done: p }, [
      p.normals.buffer,
      p.faces.buffer,
      p.region.buffer,
      p.areas.buffer,
    ]);
    return;
  }
  const r = orientJob(e.data.orient, (pose) => self.postMessage({ pose }));
  const buffers = [r.cornerTop.buffer, r.positions?.buffer, r.topMask?.buffer];
  self.postMessage(
    { done: r },
    buffers.filter((b): b is ArrayBuffer => !!b),
  );
};
