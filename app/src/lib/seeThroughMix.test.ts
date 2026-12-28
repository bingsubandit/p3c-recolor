// See-through parts with an added colour (plan step 3C.3): which mixes are offered, what the group prints in,
// the estimate, the export, and that a clear filament is not mixed into an opaque colour by itself.
import { afterEach, describe, expect, it } from 'vitest';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { clearOptics, tintedOptics } from './benchmark/s3cModel';
import { BUILTIN_SET, clearOnlyByHand, type FilamentSet } from './filaments';
import { candidateRecipes, recipeKey } from './optimizer';
import { emptyState, setTransparency, buildGroups, solve } from './palette';
import {
  formOptics,
  resolveSeeThrough,
  seeThroughColor,
  seeThroughMixOptions,
  type SeeThroughForm,
} from './seeThrough';
import * as Sets from './sets';

const [CYAN, MAGENTA, YELLOW, BLACK, WHITE] = BUILTIN_SET.filaments;
const set: FilamentSet = {
  id: 'glass',
  name: 'glass',
  filaments: [
    CYAN,
    MAGENTA,
    YELLOW,
    { ...BLACK, calibrationOnly: true },
    WHITE,
    {
      name: 'Clear',
      hex: '#eeeeee',
      transparency: { kind: 'clear' as const },
    },
  ].map((f, i) => ({ ...f, slot: i + 1, abbr: f.name.slice(0, 2) })),
};

const t = { kind: 'clear' as const, mix: { slot: 1, share: 0.2 } };

afterEach(async () => {
  await Sets.resetSetupForTests();
});

async function use(s: FilamentSet) {
  installMemStorage();
  await Sets.resetSetupForTests();
  await Sets.saveSet(s);
}

describe('colours added to a see-through part', () => {
  it('offers the other usable filaments, whatever their type, in shares the printer can lay', async () => {
    await use(set);
    const o = seeThroughMixOptions(6, set.filaments);
    expect(o.map((x) => x.name)).toEqual([
      CYAN.name,
      MAGENTA.name,
      YELLOW.name,
      WHITE.name,
    ]);
    // the smallest share is the thinnest sub-layer the app prints (0.03 mm of a 0.2 mm layer)
    expect(o[0].shares[0]).toBe(0.15);
    expect(o[0].shares.at(-1)).toBeLessThan(1);
    expect(
      seeThroughMixOptions(
        6,
        set.filaments.map((f) =>
          f.slot === 1 ? { ...f, material: 'PETG' } : f,
        ),
      ).map((x) => x.slot),
    ).toContain(1);
  });

  it('prints in the clear filament and the colour, higher slot on top; alone when the colour cannot be used', async () => {
    await use(set);
    expect(resolveSeeThrough(t, '#cfe8ee', set.filaments)).toEqual({
      slots: [1, 6],
      ratios: [0.2, 0.8],
    });
    expect(
      resolveSeeThrough(
        { ...t, mix: { slot: 4, share: 0.2 } },
        '#cfe8ee',
        set.filaments,
      ),
    ).toEqual({ slots: [6], ratios: [1] });
    expect(resolveSeeThrough({}, '#cfe8ee', set.filaments)).toEqual({
      slots: [6],
      ratios: [1],
    });
  });

  it('is the recipe of the group, and opaque colours are not given the clear filament', async () => {
    await use(set);
    expect(clearOnlyByHand(set)).toEqual([6]);
    expect(candidateRecipes().some((c) => c.recipe.slots.includes(6))).toBe(
      false,
    );
    let state = emptyState([1, 2], { 1: '#cfe8ee', 2: '#e8f4f6' });
    const groups = buildGroups(state, { 1: 1, 2: 1 });
    const set1 = setTransparency(state, groups, { 1: 'part' }, 1, t);
    expect(set1.ok).toBe(true);
    if (set1.ok) state = set1.state;
    const { recipes } = solve(
      state,
      { 1: 1, 2: 1 },
      {},
      {
        seeThroughSlot: (x, colour) =>
          resolveSeeThrough(x, colour, set.filaments),
      },
    );
    expect(recipeKey(recipes[1])).toBe(
      recipeKey({ slots: [1, 6], ratios: [0.2, 0.8] }),
    );
    expect(recipes[2].slots).not.toContain(6);
  });

  it('keeps a clear filament in the opaque colours of a set with nothing else', () => {
    expect(
      clearOnlyByHand({
        ...set,
        filaments: set.filaments.filter((f) => f.slot === 6),
      }),
    ).toEqual([]);
  });

  it('estimates the mix from both filaments, over white and black', () => {
    const fil = set.filaments[5];
    const see = (share: number, background: 'white' | 'black') => {
      const mix = {
        recipe: { slots: [1, 6], ratios: [share, 1 - share] },
        filaments: set.filaments,
      };
      return seeThroughColor({ ...t, background }, 2, fil, undefined, mix).lin;
    };
    const alone = seeThroughColor({ kind: 'clear' }, 2, fil).lin;
    const little = see(0.2, 'white');
    const much = see(0.5, 'white');
    // cyan takes red out of the white behind it, the more the larger its share
    expect(little[0]).toBeLessThan(alone[0]);
    expect(much[0]).toBeLessThan(little[0]);
    expect(see(0.2, 'black')[2]).toBeLessThan(little[2]);
  });

  it('switches to a registered form with one value, using the optics of its scoring model', () => {
    const form: SeeThroughForm = {
      surface: true,
      muaClear: 0.02,
      musClear: 0.2,
      tint: 1.5,
    };
    const p = { muaClear: 0.02, musClear: 0.2, tint: 1.5 };
    expect(formOptics(set.filaments[5], form)).toEqual(clearOptics(p));
    expect(
      formOptics({ hex: '#2a6fd0', transparency: { kind: 'tinted' } }, form),
    ).toEqual(tintedOptics('#2a6fd0', p));
    const bg = { kind: 'clear' as const };
    const now = seeThroughColor(bg, 3, set.filaments[5]);
    const frozen = seeThroughColor(
      bg,
      3,
      set.filaments[5],
      undefined,
      undefined,
      form,
    );
    expect(frozen.lin).not.toEqual(now.lin);
  });
});
