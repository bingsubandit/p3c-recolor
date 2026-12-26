// @vitest-environment jsdom
// Calibration as steps: Back and Next, the card choice only when the app cannot tell, and in no state an expander
// that opens to nothing.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { CalibrationDialog } from '../../src/components/CalibrationDialog';
import { printedCards } from '../../src/lib/calibration/cardPlanStore';
import { planSwatch } from '../../src/lib/calibration/swatch';
import { PRESETS, type FilamentSet } from '../../src/lib/filaments';
import * as Sets from '../../src/lib/sets';
import './setup';

const preset = (id: string): FilamentSet => ({
  ...structuredClone(PRESETS.find((p) => p.id === id)!),
  id: `own-${id}`,
  builtin: undefined,
});
const SEE_THROUGH: FilamentSet = {
  id: 'petg',
  name: 'PETG set',
  filaments: [
    { slot: 1, name: 'White', hex: '#f4f4f4', td: 5 },
    { slot: 2, name: 'Black PETG', hex: '#101010', td: 0.7, material: 'PETG' },
    {
      slot: 3,
      name: 'Clear PETG',
      hex: '#f0f0f0',
      material: 'PETG',
      transparency: { kind: 'clear' },
    },
  ],
};

afterEach(async () => {
  cleanup();
  localStorage.clear();
  await Sets.resetSetupForTests();
});

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name });

/** Every expander opens to something, and no list to choose from has fewer than two entries. */
async function noEmptyExpander(user: UserEvent) {
  const dlg = screen.getByRole('dialog');
  for (const head of dlg.querySelectorAll<HTMLElement>(
    'button[aria-expanded]',
  )) {
    if (head.closest('[hidden]')) continue;
    if (head.getAttribute('aria-expanded') === 'false') await user.click(head);
    const body = document.getElementById(
      head.getAttribute('aria-controls') ?? '',
    );
    expect(
      `${head.textContent}: ${body?.textContent || body?.querySelector('svg,img') ? 'content' : 'empty'}`,
    ).toBe(`${head.textContent}: content`);
  }
  for (const d of dlg.querySelectorAll('details'))
    expect(d.children.length).toBeGreaterThan(1);
  for (const s of dlg.querySelectorAll('select'))
    expect(s.options.length).toBeGreaterThan(1);
}

describe('calibration steps', () => {
  const sets: [string, FilamentSet | undefined][] = [
    ['the default set', undefined],
    ['a set without black or white', preset('cmy')],
    ['a set without black', preset('cmyw')],
    ['a set of seven', preset('cmykw-extra')],
    ['a see-through set', SEE_THROUGH],
  ];
  for (const [name, set] of sets)
    it(`has no empty expander and Back and Next on every step: ${name}`, async () => {
      if (set) await Sets.saveSet(set);
      const user = userEvent.setup();
      render(<CalibrationDialog onClose={() => {}} />);
      await noEmptyExpander(user);
      expect(button('Back').disabled).toBe(true);
      await user.click(button('Next'));
      await noEmptyExpander(user);
      // nothing to read yet
      expect(button('Next').disabled).toBe(true);
      await user.click(button('Back'));
      expect(
        screen.getByRole('button', { name: 'Download card' }),
      ).toBeTruthy();
    });

  it('asks which card was printed only when the app cannot tell', async () => {
    await Sets.saveSet(preset('cmy'));
    const user = userEvent.setup();
    const first = render(<CalibrationDialog onClose={() => {}} />);
    await user.click(button('Next'));
    // two designs and no record: no photo is read before one is picked
    expect(screen.queryByRole('button', { name: /Choose photo/ })).toBeNull();
    await user.click(screen.getByRole('radio', { name: /Older card/ }));
    expect(screen.getByRole('button', { name: /Choose photo/ })).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: /Newer card/ }));
    expect(screen.getByRole('button', { name: /Choose photo/ })).toBeTruthy();
    first.unmount();
    render(<CalibrationDialog onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Download card' }));
    await waitFor(() => expect(printedCards()).toHaveLength(1));
    await user.click(button('Next'));
    expect(screen.queryByTestId('card-plan-source')).toBeNull();
    expect(screen.getByRole('button', { name: /Choose photo/ })).toBeTruthy();
  });

  it('the swatch flow has the same footer and no empty expander', async () => {
    const user = userEvent.setup();
    const swatch = planSwatch([
      {
        id: 1,
        target: '#336699',
        recipe: { slots: [1, 5], ratios: [0.3, 0.7] },
      },
    ]);
    render(<CalibrationDialog onClose={() => {}} swatch={swatch} />);
    await noEmptyExpander(user);
    expect(button('Next').disabled).toBe(true);
    await user.click(button('Back'));
    await noEmptyExpander(user);
    expect(button('Back').disabled).toBe(true);
    await user.click(button('Next'));
    expect(screen.getByRole('button', { name: /Choose photo/ })).toBeTruthy();
  });
});
