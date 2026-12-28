// @vitest-environment jsdom
// The "Don't use in mixes" control of the Setup panel (plan step 3A.2).
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { SpoolTiles } from '../../src/components/SpoolTiles';
import { appWarnings } from '../../src/lib/warnings';
import * as Sets from '../../src/lib/sets';

const spools = () => screen.getAllByTestId('spool');
const open = async (user: ReturnType<typeof userEvent.setup>, slot: number) => {
  await user.click(
    screen.getByRole('button', { name: new RegExp(`^Slot ${slot}:`) }),
  );
  await user.click(screen.getByRole('button', { name: 'Edit details' }));
  return screen.getByRole('checkbox', { name: "Don't use in mixes" });
};

afterEach(async () => {
  cleanup();
  Sets.setSetupObserver(null);
  await Sets.resetSetupForTests();
});

describe("Setup panel: don't use in mixes", () => {
  it('marks a spool as one named step, shows it apart, and says when too few are left to mix', async () => {
    await Sets.saveSet({
      id: 'three',
      name: 'three',
      filaments: [
        { slot: 1, name: 'Cyan', hex: '#0086d6' },
        { slot: 2, name: 'Black', hex: '#101010' },
        { slot: 3, name: 'White', hex: '#f5f5f5' },
      ],
    });
    const steps: (string | null)[] = [];
    Sets.setSetupObserver(({ label, first }) => {
      if (first) steps.push(label);
    });
    const user = userEvent.setup();
    render(<SpoolTiles rings={['dashed', 'dashed', 'dashed']} />);

    await user.click(await open(user, 2));
    await waitFor(() =>
      expect(spools()[1].textContent).toContain('Not in mixes'),
    );
    expect(steps).toEqual(['Keep for calibration only']);
    expect(spools()[0].textContent).not.toContain('Not in mixes');
    const oneToMix = () =>
      appWarnings({ set: Sets.activeSet(), canAdd: true }).find(
        (w) => w.id === 'one-to-mix',
      );
    expect(oneToMix()).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(await open(user, 3));
    await waitFor(() =>
      expect(oneToMix()?.text).toBe('Only Cyan can be mixed'),
    );
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // editing the spool's details keeps the mark
    await user.click(
      await open(user, 3).then(() =>
        within(
          screen.getByRole('dialog', { name: /^Filament for slot/ }),
        ).getByRole('button', { name: 'Save' }),
      ),
    );
    await waitFor(() =>
      expect(Sets.activeSet().filaments[2].calibrationOnly).toBe(true),
    );

    const last = await open(user, 1);
    expect((last as HTMLInputElement).disabled).toBe(true);
  });
});
