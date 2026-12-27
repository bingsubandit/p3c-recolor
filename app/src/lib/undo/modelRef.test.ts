import { describe, expect, it } from 'vitest';
import type { LoadedModel } from '../types';
import { DEFAULT_PARAMS } from '../optimizer';
import { modelBytes, retainedModelBytes, type ModelRef } from './modelRef';
import { createProjectHistory, emptyDoc, type ProjectDoc } from './store';
import { placedObject, type PlacedObject } from '../scene/scene';

const ref = (tris: number, id: string): ModelRef => ({
  loaded: {
    positions: new Float32Array(9 * tris),
    states: new Uint16Array(tris),
    sourcePalette: [id],
    usedExtruders: [1],
    raw: null,
  } as LoadedModel,
  source: null,
  texInfo: null,
  files: [{ name: id, data: new ArrayBuffer(1000) }],
});

/** a plate of one object, or an empty one */
const doc = (model: ModelRef | null, name = 'm'): ProjectDoc => ({
  ...emptyDoc(DEFAULT_PARAMS),
  objects: model ? [placedObject(model, name, { id: 1 })] : [],
});
const modelOf = (d: ProjectDoc): ModelRef | null =>
  d.objects[0]?.source ?? null;

/** a timeline's reachable states, oldest first (by undoing all the way and counting) */
function walk(h: ReturnType<typeof createProjectHistory>) {
  const seen: (ModelRef | null)[] = [modelOf(h.state)];
  while (h.undo()) seen.push(modelOf(h.state));
  return seen;
}

describe('model steps on the project history', () => {
  const A = ref(1000, 'a');
  const B = ref(1000, 'b');
  const C = ref(1000, 'c');

  it('open, clear and undo hand back the same model object, never a copy', () => {
    const h = createProjectHistory(emptyDoc(DEFAULT_PARAMS));
    h.commit(doc(A), 'Open model');
    h.commit({ ...doc(A), selected: [1] }, 'Select');
    h.commit(emptyDoc(DEFAULT_PARAMS), 'Clear model');
    expect(modelOf(h.state)).toBeNull();
    h.undo();
    expect(modelOf(h.state)).toBe(A);
    expect(h.state.selected).toEqual([1]);
    h.undo();
    h.undo();
    expect(modelOf(h.state)).toBeNull();
    h.redo();
    expect(modelOf(h.state)).toBe(A);
  });

  it('a model change is a step even when everything else is equal', () => {
    const h = createProjectHistory(doc(A));
    h.commit(doc(B), 'Open model');
    expect(h.undoLabel).toBe('Open model');
    h.commit(doc(B), 'again');
    expect(h.undoLabel).toBe('Open model');
  });

  it('keeps at most one model besides the open one', () => {
    const h = createProjectHistory(emptyDoc(DEFAULT_PARAMS));
    h.commit(doc(A), 'Open model');
    h.commit(doc(B), 'Open model');
    h.commit(doc(C), 'Open model');
    // C is open, B can come back; A's steps are gone
    const models = walk(h);
    expect(models).toContain(B);
    expect(models).not.toContain(A);
  });

  it('Clear keeps the cleared model reachable and drops the one before it', () => {
    const h = createProjectHistory(emptyDoc(DEFAULT_PARAMS));
    h.commit(doc(A), 'Open model');
    h.commit(doc(B), 'Open model');
    h.commit(emptyDoc(DEFAULT_PARAMS), 'Clear model');
    h.undo();
    expect(modelOf(h.state)).toBe(B);
    const models = walk(h);
    expect(models).not.toContain(A);
  });

  it('bounds the bytes: the timeline holds two meshes however many steps it has', () => {
    const big = 100_000; // triangles: 3.6 MB of positions + 0.2 MB states each
    const models = Array.from({ length: 6 }, (_, i) => ref(big, `m${i}`));
    const h = createProjectHistory(emptyDoc(DEFAULT_PARAMS));
    for (const m of models) {
      h.commit(doc(m), 'Open model');
      for (let k = 0; k < 20; k++)
        h.commit({ ...doc(m), selected: [k] }, 'Select');
    }
    const one = modelBytes(models[0]);
    // collect the past by undoing, counting distinct models
    const held = new Set<ModelRef | null>(walk(h));
    held.delete(null);
    expect(held.size).toBeLessThanOrEqual(2);
    expect(one).toBe(9 * 4 * big + 2 * big + 1000);
    expect(retainedModelBytes([], doc(models[0]))).toBe(one);
  });

  it('counts source meshes, textures and stored files in the model bytes', () => {
    const m: ModelRef = {
      ...ref(1, 'x'),
      source: {
        pos: new Float32Array(30),
        tris: new Uint32Array(6),
        triMat: new Uint16Array(2),
        materials: [
          {
            flat: 0,
            uvChannel: 0,
            tex: { rgb: new Int32Array(100) } as never,
          },
        ],
        warnings: [],
        upAxis: 'y',
        format: 'glb',
      },
    };
    expect(modelBytes(m)).toBe(36 + 2 + 1000 + 120 + 24 + 4 + 400);
    expect(modelBytes(null)).toBe(0);
  });
});

describe('several objects on the history', () => {
  const big = ref(3000, 'big');
  const small = ref(1000, 'small');
  const other = ref(1000, 'other');
  const object = (id: number, source: ModelRef) =>
    placedObject(source, `o${id}`, { id });
  const plate = (...objects: PlacedObject[]): ProjectDoc => ({
    ...emptyDoc(DEFAULT_PARAMS),
    objects,
  });
  const turn = [1, 0, 0, 0, 0, -1, 0, 1, 0];

  it('undo of one object leaves the other and shares every source', () => {
    const a = object(1, big);
    const b = object(2, small);
    const h = createProjectHistory(plate(a, b));
    h.commit(plate(a, { ...b, rot: turn }), 'Rotate model');
    expect(h.undoLabel).toBe('Rotate model');
    h.undo();
    expect(h.state.objects[1]).toBe(b);
    h.redo();
    expect(h.state.objects[0]).toBe(a);
    expect(h.state.objects[1].source).toBe(small);
    expect(h.state.objects[1].rot).toEqual(turn);
  });

  it('counts a source once however many copies show it', () => {
    const d = plate(object(1, big), object(2, big));
    expect(retainedModelBytes([], d)).toBe(modelBytes(big));
  });

  it('keeps removed objects while they fit in the largest state', () => {
    const [a, b, c] = [object(1, big), object(2, small), object(3, other)];
    const h = createProjectHistory(plate(a, b, c));
    h.commit(plate(a, b), 'Remove');
    h.commit(plate(a), 'Remove');
    h.undo();
    h.undo();
    expect(h.state.objects).toEqual([a, b, c]);
  });

  it('drops what would hold more than the largest state', () => {
    const big2 = ref(3000, 'big2');
    const h = createProjectHistory(plate(object(1, big)));
    h.commit(plate(object(2, big2)), 'Open model');
    h.commit(plate(object(3, small)), 'Open model');
    // big2 can come back; holding big as well would be twice the largest state
    h.undo();
    expect(h.state.objects[0].source).toBe(big2);
    expect(h.undo()).toBe(false);
  });
});

describe('shares of one file on the history', () => {
  const file = ref(2000, 'file');
  const half = (from: number): ModelRef => ({
    ...file,
    loaded: {
      ...file.loaded,
      positions: file.loaded.positions.subarray(from * 9, (from + 1000) * 9),
      states: file.loaded.states.subarray(from, from + 1000),
    },
  });
  const a = placedObject(half(0), 'a', { id: 1 });
  const b = placedObject(half(1000), 'b', { id: 2 });
  const whole = placedObject(file, 'file', { id: 3 });
  const plate = (...objects: PlacedObject[]): ProjectDoc => ({
    ...emptyDoc(DEFAULT_PARAMS),
    objects,
  });

  it('counts the buffers of the file once', () => {
    expect(retainedModelBytes([], plate(a, b))).toBe(modelBytes(file));
    expect(modelBytes(a.source)).toBe(modelBytes(file));
  });

  it('split, remove, undo twice', () => {
    const h = createProjectHistory(plate(whole));
    h.commit(plate(a, b), 'Split model');
    h.commit(plate(a), 'Remove');
    expect(h.undo()).toBe(true);
    expect(h.undo()).toBe(true);
    expect(h.state.objects).toEqual([whole]);
  });

  it('split, clear, undo twice', () => {
    const h = createProjectHistory(plate(whole));
    h.commit(plate(a, b), 'Split model');
    h.commit(plate(), 'Clear model');
    expect(h.undo()).toBe(true);
    expect(h.undo()).toBe(true);
    expect(h.state.objects).toEqual([whole]);
  });
});
