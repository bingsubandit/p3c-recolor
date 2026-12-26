import { afterEach, describe, expect, it } from 'vitest';
import { prepareMesh } from './job';
import { loadPrepared, preparedOf, setOrientWorker } from './run';

const mesh = () => ({
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  states: new Uint16Array([1]),
  usedExtruders: [1],
});

describe('prepared meshes', () => {
  afterEach(() => setOrientWorker(null));

  it('are kept for every open object: two in turn do not prepare each other again', async () => {
    let jobs = 0;
    setOrientWorker(() => {
      const w = {
        onmessage: null as ((e: { data: unknown }) => void) | null,
        postMessage(job: { prepare: ReturnType<typeof mesh> }) {
          jobs++;
          queueMicrotask(() =>
            w.onmessage?.({ data: { done: prepareMesh(job.prepare) } }),
          );
        },
        terminate() {},
      };
      return w as unknown as Worker;
    });
    const a = mesh(),
      b = mesh();
    const [first, again] = [loadPrepared(a), loadPrepared(a)];
    await loadPrepared(b);
    expect(await again).toBe(await first);
    expect(preparedOf(a.positions)).toBe(await first);
    await loadPrepared(a);
    expect(jobs).toBe(2);
  });
});
