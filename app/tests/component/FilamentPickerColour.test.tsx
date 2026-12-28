// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilamentPicker } from '../../src/components/FilamentPicker';
import type { SetFilament } from '../../src/lib/filaments';
import './setup';

const current: SetFilament = {
  slot: 5,
  name: 'White',
  hex: '#FFFFFF',
  td: 1,
} as SetFilament;

describe('FilamentPicker colour input', () => {
  it.each([
    ['drag then change', true],
    ['drag only (no change event)', false],
  ])(
    '%s: the hex field follows and the applied filament has the colour',
    async (_n, change) => {
      const user = userEvent.setup();
      const onApply = vi.fn();
      render(
        <FilamentPicker
          slot={5}
          current={current}
          canRemove={false}
          onApply={onApply}
          onRemove={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      await user.click(
        screen.getByRole('button', { name: 'Custom filament…' }),
      );
      await user.type(screen.getByLabelText('Filament name'), 'Greenish');
      const picker = screen.getByLabelText(
        'Filament colour picker',
      ) as HTMLInputElement;
      for (const h of ['#101010', '#406080', '#8040c0', '#12ab34'])
        fireEvent.input(picker, { target: { value: h } });
      if (change) fireEvent.change(picker);
      expect(picker.value).toBe('#12ab34');
      expect(screen.getByLabelText('Filament colour')).toHaveValue('#12ab34');
      await user.click(
        within(
          screen.getByRole('dialog', { name: /^Filament for slot/ }),
        ).getByRole('button', { name: 'Save' }),
      );
      expect(onApply).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Greenish', hex: '#12ab34' }),
      );
    },
  );
});
