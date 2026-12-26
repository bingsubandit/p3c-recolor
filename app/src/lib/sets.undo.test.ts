import { afterEach, describe, expect, it } from 'vitest';
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import * as Sets from './sets';

const cmy: Sets.SetupState['sets'][number] = {
  id: 'cmy-obs',
  name: 'CMY',
  filaments: [
    ['Cyan', '#0086D6'],
    ['Magenta', '#EC008C'],
    ['Yellow', '#F4EE2A'],
  ].map(([name, hex], i) => ({ slot: i + 1, name, hex, td: 3 })),
};

afterEach(async () => {
  Sets.setSetupObserver(null);
  await Sets.resetSetupForTests({ old: true });
});

describe('setup changes seen by the undo history', () => {
  it('one action is one named step however many writes it makes; the writes after the first are not "first"', async () => {
    const seen: { label: string | null; first: boolean }[] = [];
    Sets.setSetupObserver(({ label, first }) => seen.push({ label, first }));
    await Sets.setupStep('Remove filament', async () => {
      await Sets.saveSet(cmy);
      await Sets.selectModel('bambu-x1-carbon');
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen.map((s) => s.label))).toEqual(
      new Set(['Remove filament']),
    );
    expect(seen.filter((s) => s.first)).toHaveLength(1);
    expect(seen[0].first).toBe(true);
  });

  it('a function called on its own names its step; restoring a state is not reported and brings the active set back', async () => {
    const before = Sets.getSetupState();
    const seen: (string | null)[] = [];
    Sets.setSetupObserver(({ label }) => seen.push(label));
    await Sets.saveSet(cmy);
    expect(seen[0]).toBe('Edit filament set');
    expect(Sets.activeSet().id).toBe('cmy-obs');
    seen.length = 0;
    await Sets.restoreSetupState(before);
    expect(seen).toEqual([]);
    expect(Sets.activeSet().builtin).toBe(true);
    expect(Sets.isApplyingSetup()).toBe(false);
  });
});
