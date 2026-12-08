import { describe, expect, it } from 'vitest';
import { drawTruth, priorModel } from '../../../../tests/helpers/simObsV3';
import { bakeGeometry } from '../../lightmodel/v2/backing';
import { predictObs } from '../../lightmodel/v2/predict';
import type { RecipeRef } from '../../lightmodel/v2/types';
import { evalRequest, type EvalRequest } from './evalcore';
import {
  CELL_COARSE,
  CELL_FAST,
  cellFidelity,
} from '../../lightmodel/v2/hybrid';
import { hybridEval, newHybridState, resolveHybrid } from './hybriddriver';

const model = drawTruth(priorModel(), 81);
const mix: RecipeRef = { comps: [0, 3], ratios: [0.9, 0.1] };
const run = (st: ReturnType<typeof newHybridState>, req: EvalRequest) => {
  const g = hybridEval(st, req);
  let s = g.next();
  while (!s.done) s = g.next(evalRequest(s.value));
  return s.value;
};

describe('hybrid driver', () => {
  const skinW = {
    ...bakeGeometry(model, mix, 90),
    depth: 0.42,
    backing: {
      kind: 'solid' as const,
      material: 4,
      thickness: 7.58,
      then: { kind: 'escape' as const },
    },
  };
  const items = [
    { recipe: mix, geometry: bakeGeometry(model, mix, 'top'), seed: 11 },
    { recipe: mix, geometry: bakeGeometry(model, mix, 90), seed: 12 },
    { recipe: mix, geometry: skinW, seed: 13 },
  ];
  const req: EvalRequest = { model, items, photons: 6000, grad: true };

  it('at the stage anchor, surrogate rows return the kernel values and a repeat gives the same', () => {
    const st = newHybridState();
    const a = run(st, req);
    expect(st.routes).toEqual({ ad: 1, cell: 0, mc: 0, gap: 1, tail: 1 });
    const mc = predictObs(model, mix, items[1].geometry, {
      photons: 6000,
      seed: 12,
      grad: true,
    });
    expect(a[1].value).toEqual(mc.value);
    expect(a[1].grad![0]['mut:0']).toBe(mc.grad![0]['mut:0']);
    const b = run(st, req);
    expect(st.refreshes).toBe(1);
    for (const i of [1, 2])
      for (let c = 0; c < 3; c++)
        expect(b[i].value[c]).toBeCloseTo(a[i].value[c], 10);
    expect(b[0].variance).toEqual([0, 0, 0]);
  });

  it('away from the anchor a surrogate row follows the model, a new seed set refreshes', () => {
    const st = newHybridState();
    run(st, req);
    const m2 = {
      ...model,
      filaments: model.filaments.map((f) => ({
        ...f,
        mut: f.mut.map((v) => v * 1.05) as typeof f.mut,
      })),
    };
    const b = run(st, { ...req, model: m2, grad: false });
    const mc = predictObs(m2, mix, items[1].geometry, {
      photons: 60000,
      seed: 99,
    });
    for (let c = 0; c < 3; c++)
      expect(Math.abs(b[1].value[c] - mc.value[c])).toBeLessThan(0.02);
    run(st, { ...req, items: items.map((i) => ({ ...i, seed: i.seed + 1 })) });
    expect(st.refreshes).toBe(2);
  });

  it('cell route: wall, skin and roof rows are evaluated by the cell alone, no kernel runs, repeat is identical', () => {
    const st = newHybridState({ cell: true, cellRoofs: true });
    const roof = bakeGeometry(model, mix, 45);
    const it2 = [
      items[0],
      items[1],
      items[2],
      { recipe: mix, geometry: roof, seed: 14 },
    ];
    const kinds: string[] = [];
    const g = hybridEval(st, { ...req, items: it2, photons: 1000 });
    let s = g.next();
    while (!s.done) {
      kinds.push(`${s.value.kind}:${s.value.items.length}`);
      if (s.value.kind === 'cell') expect(s.value.cell).toEqual(CELL_COARSE);
      s = g.next(evalRequest(s.value));
    }
    expect(st.routes).toEqual({ ad: 1, cell: 3, mc: 0, gap: 0, tail: 0 });
    expect(kinds.sort()).toEqual(['ad:1', 'cell:3']);
    const out = s.value;
    expect(out[1].variance).toEqual([0, 0, 0]);
    expect(out[1].steps).toBe(0);
    expect(out[3].grad![0]['mut:0']).toBeTypeOf('number');
    const again = run(st, { ...req, items: it2, photons: 1000 });
    expect(again[3].value).toEqual(out[3].value);
  });

  it('cell mode: a roof row (roofs off) runs the kernel at every pass, with no surrogate', () => {
    const st = newHybridState({ cell: true });
    const roof = {
      recipe: mix,
      geometry: bakeGeometry(model, mix, 45),
      seed: 21,
    };
    const rq: EvalRequest = { ...req, items: [roof], photons: 3000 };
    const a = run(st, rq);
    expect(st.routes.mc).toBe(1);
    const m2 = {
      ...model,
      filaments: model.filaments.map((f) => ({
        ...f,
        mut: f.mut.map((v) => v * 1.3) as typeof f.mut,
      })),
    };
    const b = run(st, { ...rq, model: m2 });
    const mc = predictObs(m2, mix, roof.geometry, {
      photons: 3000,
      seed: 21,
      grad: true,
    });
    expect(b[0].value).toEqual(mc.value);
    expect(b[0].value).not.toEqual(a[0].value);
  });

  it('cell fidelity follows the photon count: coarse early, fast in the last stage', () => {
    expect(cellFidelity(12000)).toEqual(CELL_COARSE);
    expect(cellFidelity(40000)).toEqual(CELL_FAST);
    expect(cellFidelity(160000)).toEqual(CELL_FAST);
  });
});

describe('resolveHybrid defaults', () => {
  it('a staged fit defaults to the cell route with roofs off; hybrid false and unstaged stay plain', () => {
    expect(resolveHybrid({ staged: {} })).toEqual({ cell: true });
    expect(resolveHybrid({ staged: {}, hybrid: { budgetMs: 5 } })).toEqual({
      cell: true,
      budgetMs: 5,
    });
    expect(resolveHybrid({ staged: {}, hybrid: { cell: false } })).toEqual({
      cell: false,
    });
    expect(resolveHybrid({ staged: {}, hybrid: false })).toBeUndefined();
    expect(resolveHybrid({})).toBeUndefined();
    expect(resolveHybrid({ staged: {} })!.cellRoofs).toBeUndefined();
  });
});
