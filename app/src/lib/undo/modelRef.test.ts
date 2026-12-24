import { describe, expect, it } from 'vitest';
import type { LoadedModel } from '../types';
import { DEFAULT_PARAMS } from '../optimizer';
import { modelBytes, retainedModelBytes, type ModelRef } from './modelRef';
import { createProjectHistory, emptyDoc, type ProjectDoc } from './store';

const ref = (tris: number, id: string): ModelRef => ({
  loaded: {
    positions: new Float32Array(9 * tris),
    states: new Uint16Array(tris),
    sourcePalette: [id],
    usedExtruders: [1],
    raw: null,
  } as LoadedModel,
  source: null,
  tex: null,
  texInfo: null,
  files: [{ name: id, data: new ArrayBuffer(1000) }],
});

const doc = (model: ModelRef | null, name = 'm'): ProjectDoc => ({
  ...emptyDoc(DEFAULT_PARAMS),
  model,
  name,
});

/** a timeline's reachable states, oldest first (by undoing all the way and counting) */
function walk(h: ReturnType<typeof createProjectHistory>) {
  const seen: (ModelRef | null)[] = [h.state.model];
  while (h.undo()) seen.push(h.state.model);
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
    expect(h.state.model).toBeNull();
    h.undo();
    expect(h.state.model).toBe(A);
    expect(h.state.selected).toEqual([1]);
    h.undo();
    h.undo();
    expect(h.state.model).toBeNull();
    h.redo();
    expect(h.state.model).toBe(A);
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
    expect(h.state.model).toBe(B);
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
