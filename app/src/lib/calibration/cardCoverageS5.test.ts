// The S5 decision rule (coverageDecision.ts) on the planned cards. Off by default: production uses the legacy rule
// (cardCoverage.test.ts). Expectations here are those of rule 's5' (project/research/s5-band-results-2026-12-16.md).
import { afterEach, describe, expect, it } from 'vitest';
import * as Sets from '../sets';
import { type SetFilament } from '../filaments';
import { planCard } from './card';
import { planCoverage } from './cardCoverage';
import { currentModel } from './store';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

const F = (
  name: string,
  hex: string,
  td = 3,
  extra: Partial<SetFilament> = {},
): SetFilament => ({
  slot: 0,
  name,
  hex,
  td,
  ...extra,
});
const withSlots = (fs: SetFilament[]) =>
  fs.map((f, i) => ({ ...f, slot: i + 1 }));
const EIGHT = withSlots([
  F('Red', '#d02020'),
  F('Orange', '#e8761a'),
  F('Yellow', '#e8d020'),
  F('Green', '#2fa04a'),
  F('Blue', '#2040d0'),
  F('Violet', '#6a2fa0', 2),
  F('Jet Black', '#101010', 0.6, { brand: 'Overture' }),
  F('Snow White', '#f2f2f2', 4, { brand: 'Bambu' }),
]);

describe('S5 rule (research code, rule: s5) on the planned card', () => {
  it('CMYKW: Cyan, Magenta and White are determined by the card (two doublings of the undecided rows), Black is borderline; rejected cells make a material estimated with a targeted request', async () => {
    const plan = planCard();
    // photo rejection: every cell with magenta except its solo is rejected
    const accepted = new Set(
      plan.nubs
        .filter(
          (n) => !(n.recipe.slots.includes(2) && n.recipe.slots.length > 1),
        )
        .map((n) => n.index),
    );
    const cov = planCoverage(currentModel(), plan, accepted, {
      seed: 11,
      stages: ['limited', 'accepted'],
      maxGrowth: 2,
      rule: 's5',
    });
    {
      // Step 6 (Dec 16): the per-parameter variance with the others free replaces the regularised marginal. S5 v2 (Dec
      // 16, review): the action is the Bayes action g = D_J + s^2 / 2 < 0 and borderline is a label only, so Black,
      // which v1 kept at the estimate as borderline, is fitted in all three channels on this seed (expectation changed
      // because the rule changed). The test used Cyan for the rejection; it uses Magenta, which the decision fits.
      const lim = cov.limited!;
      expect(lim.calibrated).toEqual(expect.arrayContaining([0, 1, 4]));
      expect(lim.materials[3].state).toBe('calibrated');
      expect(lim.free).toEqual(
        expect.arrayContaining([
          [1, 0],
          [1, 1],
          [1, 2],
        ]),
      );
    }
    const acc = cov.accepted!;
    expect(acc.materials[1].state).toBe('estimated');
    expect(acc.materials[1].mixtures).toBe(0);
    expect(acc.materials[1].reshoot).toMatch(
      /Magenta stays estimated: photograph the card again so that cells/,
    );
    // per material report: shared references and a sensitivity per parameter
    const k = acc.materials[0];
    expect(k.sharedRefs).toEqual({ black: true, white: true });
    expect(k.mut).toHaveLength(3);
    expect(k.mut.every((p) => p.sd > 0 && Number.isFinite(p.ratio))).toBe(true);
    // every decision is one of the three states, and 'fit' is the only one that frees a pair
    for (const m of acc.materials)
      for (const p of m.mut)
        expect(['fit', 'keep', 'borderline']).toContain(p.decision);
    expect(acc.free.length).toBe(
      acc.materials.reduce(
        (n, m) => n + m.mut.filter((p) => p.decision === 'fit').length,
        0,
      ),
    );
  }, 600000);

  it('eight filaments in one card of 16 cells: the report says which are not determined', async () => {
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
    const plan = planCard();
    const cov = planCoverage(
      currentModel(),
      plan,
      new Set(plan.nubs.map((n) => n.index)),
      {
        seed: 11,
        stages: ['limited', 'accepted'],
        rule: 's5',
      },
    );
    const byName = Object.fromEntries(
      cov.limited!.materials.map((m) => [m.name, m.state]),
    );
    expect(byName.Green).toBe('estimated');
    expect(byName.Blue).toBe('estimated');
    // Step 6 (Dec 16): Jet Black (the K reference) is not determined in every channel with the other filaments' errors
    // carried into it (before: calibrated by the regularised marginal); its channels are keep or borderline
    expect(byName['Jet Black']).toBe('estimated');
    expect(byName['Snow White']).toBe('calibrated');
    expect(cov.limited!.calibrated.length).toBeLessThan(8);
    // Red's blue channel is absorbed too strongly for the card to see its extinction (the ratio is about 0.5 and
    // stays below 1 in every seed set; the old finite-difference rows scattered it from 0.03 to 4)
    const red = cov.limited!.materials.find((m) => m.name === 'Red')!;
    expect(red.mut[2].constrained).toBe(false);
    // nothing was lost to rejection: the accepted stage equals the limited one
    expect(cov.accepted!.materials.map((m) => m.state)).toEqual(
      cov.limited!.materials.map((m) => m.state),
    );
  }, 600000);
});
