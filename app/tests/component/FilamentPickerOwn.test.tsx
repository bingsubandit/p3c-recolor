// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinModel } from '../fixtures/historical/ownerFit';
import { FilamentPicker } from '../../src/components/FilamentPicker';
import * as Sets from '../../src/lib/sets';
import './setup';

beforeEach(async () => {
  localStorage.clear();
  await Sets.resetSetupForTests();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await Sets.resetSetupForTests();
});

const current = { slot: 1, name: 'Other', hex: '#123456', td: 1 };
const open = () => {
  const onApply = vi.fn();
  render(
    <FilamentPicker
      slot={1}
      current={current}
      canRemove={false}
      onApply={onApply}
      onRemove={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  return onApply;
};
const yours = () =>
  within(screen.getByRole('list', { name: 'Your filaments' })).getAllByRole(
    'button',
  );

describe('FilamentPicker: your filaments', () => {
  it('has no such list while nothing is yours', () => {
    open();
    expect(screen.queryByRole('list', { name: 'Your filaments' })).toBeNull();
  });

  it('lists calibrated filaments first, then those of your sets, and applies one as it is stored', async () => {
    // a fit of the starter set's first filament, then a set of one's own
    await Sets.recordFit(builtinModel(), [0]);
    await Sets.saveSet({
      id: 'mine',
      name: 'Mine',
      filaments: [
        {
          slot: 1,
          brand: 'Me',
          name: 'Teal',
          hex: '#008080',
          td: 2,
          abbr: 'T',
        },
      ],
    });
    const user = userEvent.setup();
    const onApply = open();
    const names = yours().map((b) => b.getAttribute('aria-label'));
    expect(names[0]).toMatch(/, calibrated$/);
    expect(names.at(-1)).toBe('Me Teal');
    await user.type(screen.getByLabelText('Search filaments'), 'teal');
    expect(yours()).toHaveLength(1);
    await user.click(yours()[0]);
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Teal', abbr: 'T', td: 2, slot: 1 }),
    );
  });
});
