// @vitest-environment jsdom
// The warning chip and list: there only while a warning is, each with its action, said once to screen readers.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpoolTiles } from '../../src/components/SpoolTiles';
import { WarningChip } from '../../src/components/Warnings';
import * as Sets from '../../src/lib/sets';
import type { AppWarning } from '../../src/lib/warnings';
import './setup';

afterEach(async () => {
  cleanup();
  localStorage.clear();
  await Sets.resetSetupForTests();
});

const mixed: AppWarning = {
  id: 'mixed-types',
  severity: 'warn',
  text: 'Mixed filament types: PLA + PETG may not stick together well.',
  slots: [2],
  action: { label: 'Change filament', slot: 2 },
};
const alone: AppWarning = {
  id: 'one-to-mix',
  severity: 'warn',
  text: 'Only Cyan can be mixed',
  slots: [],
};

describe('the warning chip', () => {
  it('is absent without a warning, and keeps the live region', () => {
    render(<WarningChip warnings={[]} onAction={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('says one warning, counts more, and runs the action from the list', async () => {
    const onAction = vi.fn();
    const user = userEvent.setup();
    const view = render(<WarningChip warnings={[mixed]} onAction={onAction} />);
    expect(screen.getByRole('status').textContent).toBe(mixed.text);
    const chip = screen.getByRole('button', { name: `Warning: ${mixed.text}` });
    expect(chip.textContent).toContain(mixed.text);
    view.rerender(
      <WarningChip warnings={[mixed, alone]} onAction={onAction} />,
    );
    await user.click(screen.getByRole('button', { name: '2 warnings' }));
    expect(screen.getByTestId('warning-one-to-mix')).toHaveTextContent(
      'Only Cyan can be mixed',
    );
    await user.click(screen.getByRole('button', { name: 'Change filament' }));
    expect(onAction).toHaveBeenCalledWith(mixed.action);
    expect(screen.queryByRole('list', { name: 'Warnings' })).toBeNull();
  });
});

describe('the spool a warning concerns', () => {
  it('carries the mark, and the action opens its picker', () => {
    const { rerender } = render(<SpoolTiles rings={[]} warnings={[mixed]} />);
    expect(screen.getByTestId('slot-warn-2')).toBeTruthy();
    expect(screen.queryByTestId('slot-warn-1')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(
      <SpoolTiles
        rings={[]}
        warnings={[mixed]}
        request={{ ...mixed.action! }}
      />,
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
