import { afterEach, describe, expect, it } from 'vitest';
import { prepareMesh } from './job';
import { loadPrepared, preparedOf, runThumbnail, setOrientWorker } from './run';
import { defaultWorkerCount } from '../workers';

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

describe('jobs of many objects', () => {
  afterEach(() => setOrientWorker(null));

  /** workers that answer when told to */
  const held = () => {
    const posted: ReturnType<typeof mesh>[] = [];
    const answer: (() => void)[] = [];
    setOrientWorker(() => {
      const w = {
        onmessage: null as ((e: { data: unknown }) => void) | null,
        postMessage(job: { thumb: ReturnType<typeof mesh> }) {
          posted.push(job.thumb);
          answer.push(() => w.onmessage?.({ data: { done: 'x' } }));
        },
        terminate() {},
      };
      return w as unknown as Worker;
    });
    return { posted, answer };
  };
  const thumb = (m = mesh()) =>
    runThumbnail({ ...m, fallback: 1, palette: [], size: 4 });
  const turns = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  };

  it('take as many workers at once as the other pools, then wait', async () => {
    const { posted, answer } = held();
    const n = defaultWorkerCount();
    const all = Array.from({ length: n + 2 }, () => thumb());
    await turns();
    expect(posted).toHaveLength(n);
    answer[0]();
    await turns();
    expect(posted).toHaveLength(n + 1);
    for (let i = 1; i < n + 2; i++) {
      answer[i]();
      await turns();
    }
    await Promise.all(all);
  });

  it('send the arrays of one object, not of the file they are views into', async () => {
    const { posted } = held();
    const whole = new Float32Array(27),
      states = new Uint16Array(3);
    void thumb({
      positions: whole.subarray(9, 18),
      states: states.subarray(1, 2),
      usedExtruders: [1],
    });
    await turns();
    const [job] = posted;
    expect(job.positions.buffer.byteLength).toBe(36);
    expect(job.states.buffer.byteLength).toBe(2);
  });
});
