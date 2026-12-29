// `lmmap` beside today's fit on synthetic cards, for sets and cards job 1 did not test: no filament that today's fit
// determines is lost, and the fit is finite and the same when run again. How accurate it is against today's fit is
// compared over noise seeds and truths in sims/lmmap_sets.sim.ts.
import { describe, expect, it, vi } from 'vitest';
import '../../../tests/helpers/oldTable';
import { renderScene } from '../../../tests/helpers/cardScene';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { SET_3A } from '../../../tests/helpers/set3a';
import { linToHex, type RGB } from '../color';
import { BUILTIN_SET, type FilamentSet } from '../filaments';
import { predict, type Model } from '../lightmodel/model';
import * as Sets from '../sets';
import { planCard } from './card';
import { measureCard } from './cardMeasure';
import { combineMeasurements } from './combine';
import { calibrationInputs } from './inputs';
import { fitCard } from './runCalibration';
import { currentTable } from './store';

vi.mock('../lightmodel/bake', async (orig) => ({
  ...(await orig<typeof import('../lightmodel/bake')>()),
  bakeTable: vi.fn(async (_m: unknown, o: { base: unknown }) => o.base),
}));
installMemStorage();

const [, , , BLACK, WHITE] = BUILTIN_SET.filaments;
const CLEAR: FilamentSet = {
  id: 'clear',
  name: 'clear',
  filaments: [
    {
      brand: 'SUNLU',
      name: 'Clear Blue',
      hex: '#2a6fd0',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    {
      brand: 'SUNLU',
      name: 'Clear Red',
      hex: '#d03a3a',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    {
      brand: 'SUNLU',
      name: 'Clear Orange',
      hex: '#f08a20',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    { ...BLACK, calibrationOnly: true },
    { ...WHITE, calibrationOnly: true },
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};

/** every `keep`th colour cell is missing from the partial card; 0: none */
const CASES: [string, FilamentSet | undefined, number][] = [
  ['built-in', undefined, 0],
  ['built-in, two cells in three missing', undefined, 3],
  ['clear', CLEAR, 0],
  ['Brown/Skin/Cyan', SET_3A, 0],
];

async function run(set: FilamentSet, sparse: number) {
  const plan = planCard();
  const estimate = Sets.composeModel(set);
  const truth: Model = {
    ...estimate,
    filaments: estimate.filaments.map((f) => ({
      mut: f.mut.map((v) => v * 1.3) as RGB,
      alb: [...f.alb] as RGB,
    })),
  };
  const wall = (m: Model, slots: number[], ratios: number[]) =>
    predict(
      m,
      slots.map((s) => s - 1),
      ratios,
      90,
      4000,
    ) as RGB;
  const { image, corners } = renderScene(plan, {
    width: 2400,
    height: 700,
    size: 0.875,
    noise: 0,
    cells: plan.nubs
      .slice(0, plan.cells)
      .map((n) => linToHex(wall(truth, n.recipe.slots, n.recipe.ratios))),
  });
  const { bases } = calibrationInputs(estimate, set);
  const cov = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => (i === j ? 0.09 : 0)),
  );
  const m = measureCard(
    { image, corners, cornerCov: cov, missing: { black: false, white: false } },
    plan,
    bases,
  );
  const accepted = new Set(
    m.nubs
      .map((n) => n.index)
      .filter((i) => !sparse || i >= plan.cells || i % sparse === 0),
  );
  const fit = async (lmmap: boolean) => {
    vi.stubGlobal('location', { search: lmmap ? '?lmmap' : '' });
    const got = await fitCard({
      set,
      inUse: () => estimate,
      base: currentTable,
      plan,
      fitted: combineMeasurements([m.nubs]).nubs.filter((n) =>
        accepted.has(n.index),
      ),
      accepted,
      cardPhotos: { photos: [m.nubs], dropped: [] },
      workers: 0,
      signal: new AbortController().signal,
    });
    vi.unstubAllGlobals();
    return got;
  };
  const today = await fit(false);
  const lmmap = await fit(true);
  const covered = (r: typeof today) =>
    r ? [...new Set([...r.free, ...r.references])].sort((a, b) => a - b) : [];
  const again = await fit(true);
  return {
    today: covered(today),
    lmmap: covered(lmmap),
    optics: lmmap?.res.fit.model.filaments ?? [],
    again: again?.res.fit.model.filaments ?? [],
  };
}

describe.each(CASES)('%s', (_name, chosen, sparse) => {
  it('loses no filament, and fits it finite and reproducibly', async () => {
    if (chosen) await Sets.saveSet(chosen);
    else await Sets.resetSetupForTests();
    const r = await run(chosen ?? Sets.activeSet(), sparse);
    expect(r.lmmap).toEqual(expect.arrayContaining(r.today));
    expect(r.lmmap.length).toBeGreaterThan(0);
    for (const f of r.optics)
      expect([...f.mut, ...f.alb].every(Number.isFinite)).toBe(true);
    expect(r.again).toEqual(r.optics);
  });
});
