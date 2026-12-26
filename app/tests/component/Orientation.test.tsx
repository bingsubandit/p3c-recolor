// @vitest-environment jsdom
// Turning a model does no per-triangle work on the main thread: with a worker at hand every such step is a job.
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import * as orientation from '../../src/lib/orientation';
import * as printEstimate from '../../src/lib/printEstimate';
import * as smoothNormals from '../../src/lib/smoothNormals';
import * as topFaceRule from '../../src/lib/topFaceRule';
import * as job from '../../src/lib/orient/job';
import { loadPrepared, setOrientWorker } from '../../src/lib/orient/run';
import { useOrientation } from '../../src/hooks/useOrientation';
import { makeStubModel } from '../../src/lib/stubModel';

vi.mock('../../src/lib/orientation', { spy: true });
vi.mock('../../src/lib/printEstimate', { spy: true });
vi.mock('../../src/lib/smoothNormals', { spy: true });
vi.mock('../../src/lib/topFaceRule', { spy: true });
vi.mock('../../src/lib/orient/job', { spy: true });

/** A worker that runs nothing until told to: what it is sent is all it knows. */
class HeldWorker {
  static all: HeldWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror = null;
  terminated = false;
  sent: unknown;
  constructor() {
    HeldWorker.all.push(this);
  }
  postMessage(data: unknown) {
    this.sent = data;
  }
  terminate() {
    this.terminated = true;
  }
  answer(data: unknown) {
    act(() => this.onmessage?.({ data }));
  }
}

afterEach(() => setOrientWorker(null));

/** The hook on a plate of one object. */
function useOne(
  base: Parameters<typeof useOrientation>[0][number]['base'],
  rot: number[],
  process: ReturnType<typeof printEstimate.processOf>,
) {
  const { objects, frames, settled } = useOrientation([
    { id: 1, base, rot, process, mixKeys: {} },
  ]);
  return { model: objects[0].model, frame: frames[0], settled };
}

const perTriangle = () => [
  orientation.orientModel,
  orientation.orientTransform,
  orientation.transformPositions,
  smoothNormals.smoothNormals,
  topFaceRule.topFaceDecision,
  printEstimate.sliceGeometry,
  job.orientJob,
  job.prepareMesh,
  job.boundsOf,
];

test('turning sends a job and computes nothing here; the last turn wins and the old picture stays', async () => {
  const base = makeStubModel();
  await loadPrepared(base);
  HeldWorker.all = [];
  setOrientWorker(() => new HeldWorker() as unknown as Worker);
  const proc = printEstimate.processOf({}, undefined);
  const { result, rerender } = renderHook(
    ({ rot }) => useOne(base, rot, proc),
    { initialProps: { rot: orientation.ROT_IDENT } },
  );
  // the mesh can be drawn at once, as loaded
  expect(result.current.frame?.pose.t).toEqual(orientation.T_IDENT);
  vi.clearAllMocks();

  const quarter = orientation.axisRot('x', 90);
  rerender({ rot: quarter });
  rerender({ rot: orientation.axisRot('x', 180) });
  const [, first, second] = HeldWorker.all;
  expect(first.terminated).toBe(true);
  expect(second.terminated).toBe(false);
  for (const f of perTriangle()) expect(f).not.toHaveBeenCalled();
  // nothing finished: the model is the one before
  expect(result.current.model).toBe(base);

  let settled = false;
  void result.current.settled().then(() => (settled = true));
  const t = [1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 5];
  const pose = { t, bounds: { center: [0, 0, 1], radius: 2, zMin: 0 } };
  second.answer({ pose });
  expect(result.current.frame?.pose.t).toBe(t);
  expect(result.current.frame?.result).toBeNull();
  expect(settled).toBe(false);
  const positions = new Float32Array(base.positions.length);
  second.answer({
    done: {
      ...pose,
      rot: orientation.axisRot('x', 180),
      positions,
      cornerTop: new Uint8Array(base.states.length * 3),
    },
  });
  await act(async () => {});
  expect(settled).toBe(true);
  expect(result.current.model?.positions).toBe(positions);
  expect(result.current.model?.orient).toBe(t);
  for (const f of perTriangle()) expect(f).not.toHaveBeenCalled();
});
