import { describe, expect, it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../../../../tests/helpers/simObsV3';
import { fitV2Sync } from './run';
import type { FitV2Options } from './types';

// fixParams (profile likelihood): holding a parameter at its optimum leaves the cost unchanged; a fixed parameter never moves.
describe('fixParams', () => {
  const prior = priorModel();
  const truth = {
    ...anchorWhite(drawTruth(prior, 3), 4, 6000),
    deposit: 0.01,
  };
  const sim = simulateObs({
    truth,
    units: [10, 12, 3],
    groups: [0],
    photons: 2000,
  });
  const base: FitV2Options = {
    free: [0],
    blackModel: 'patch',
    raw: { F: true, T: true },
    general: { deposit: 'shared' },
    multiStart: false,
    hybrid: false,
    photons: 400,
    maxIter: 3,
  };
  const free = fitV2Sync(prior, sim.obs, base);
  const dep = free.params!.deposit;

  it('fixing a parameter at its optimum, no iterations: the cost is unchanged', () => {
    const at = { ...base, maxIter: 0, startParams: free.params };
    const a = fitV2Sync(prior, sim.obs, at);
    const b = fitV2Sync(prior, sim.obs, {
      ...at,
      fixParams: { deposit: dep },
    });
    expect(b.cost).toBe(a.cost);
    expect(b.params!.deposit).toBe(dep);
  });

  it('fixed at the optimum, a refit does not beat the free fit by more than one step and keeps the value', () => {
    const b = fitV2Sync(prior, sim.obs, {
      ...base,
      startParams: free.params,
      fixParams: { deposit: dep },
    });
    expect(b.params!.deposit).toBe(dep);
    expect(b.cost!).toBeLessThanOrEqual(free.cost! * (1 + 1e-9));
  });

  it('a value away from the optimum is held exactly and costs at least the free fit', () => {
    const b = fitV2Sync(prior, sim.obs, {
      ...base,
      startParams: free.params,
      fixParams: { deposit: 0.04 },
    });
    expect(b.params!.deposit).toBe(0.04);
    expect(b.boundActive).toContain('deposit');
    expect(b.cost!).toBeGreaterThanOrEqual(free.cost! - 1e-6);
  });

  it('unknown keys are ignored: the fit equals the unfixed one', () => {
    const a = fitV2Sync(prior, sim.obs, base);
    const b = fitV2Sync(prior, sim.obs, { ...base, fixParams: { nope: 1 } });
    expect(b.cost).toBe(a.cost);
  });
});
