// `lmmap` beside today's fit on synthetic cards whose colours are known, for sets and cards job 1 did not test: no
// filament that today's fit determines is lost, and the fit is nearer the truth than the estimate. Synthetic (the
// model itself with more opaque filaments): it shows the path works, not that it is accurate on a print.
import { describe, expect, it, vi } from 'vitest';
import '../../../tests/helpers/oldTable';
import { renderScene } from '../../../tests/helpers/cardScene';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { SET_3A } from '../../../tests/helpers/set3a';
import { deltaE00, linToHex, linToLab, type RGB } from '../color';
import { BUILTIN_SET, type FilamentSet } from '../filaments';
import { planRecipes, predict, type Model } from '../lightmodel/model';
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
    { brand: 'SUNLU', name: 'Clear Blue', hex: '#2a6fd0', td: 6 },
    { brand: 'SUNLU', name: 'Clear Red', hex: '#d03a3a', td: 6 },
    { brand: 'SUNLU', name: 'Clear Orange', hex: '#f08a20', td: 6 },
    { ...BLACK, calibrationOnly: true },
    { ...WHITE, calibrationOnly: true },
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};

/** every `keep`th colour cell is missing from the partial card; 0: none */
const CASES: [string, FilamentSet | undefined, number][] = [
  ['built-in', undefined, 0],
  ['built-in, two cells in three missing', undefined, 3],
  ['built-in, four cells in five missing', undefined, 5],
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
  // recipes of the set's table that are not on the card
  const onCard = new Set(
    plan.nubs.map((n) =>
      JSON.stringify([n.recipe.slots.map((s) => s - 1), n.recipe.ratios]),
    ),
  );
  const all = planRecipes(set.filaments.length).specs.filter(
    (s) => !onCard.has(JSON.stringify([s.comps, s.ratios])),
  );
  const held = all.filter((_, i) => i % Math.ceil(all.length / 60) === 0);
  const error = (model: Model) =>
    held.reduce((sum, s) => {
      const slots = s.comps.map((c) => c + 1);
      return (
        sum +
        deltaE00(
          linToLab(wall(model, slots, s.ratios)),
          linToLab(wall(truth, slots, s.ratios)),
        )
      );
    }, 0) / held.length;
  const covered = (r: typeof today) =>
    r ? [...new Set([...r.free, ...r.references])].sort((a, b) => a - b) : [];
  return {
    today: covered(today),
    lmmap: covered(lmmap),
    references: lmmap?.references ?? [],
    errors: {
      estimate: error(estimate),
      today: today ? error(today.res.fit.model) : undefined,
      lmmap: lmmap ? error(lmmap.res.fit.model) : undefined,
    },
  };
}

describe.each(CASES)('%s', (name, chosen, sparse) => {
  it('loses no filament and is nearer the truth than the estimate', async () => {
    if (chosen) await Sets.saveSet(chosen);
    else await Sets.resetSetupForTests();
    const r = await run(chosen ?? Sets.activeSet(), sparse);
    console.log(name, JSON.stringify(r));
    expect(r.lmmap).toEqual(expect.arrayContaining(r.today));
    if (r.errors.lmmap !== undefined)
      expect(r.errors.lmmap).toBeLessThan(r.errors.estimate);
  });
});
