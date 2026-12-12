// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { TrustChip } from '../../src/components/TrustChip';
import { BLACK_MIX_MESSAGE } from '../../src/lib/setNotes';
import type { Trust } from '../../src/lib/trust';

const trust: Trust = {
  kind: 'estimate',
  label: 'Estimate',
  detail: 'Rough.',
  estimatedSlots: [],
};

afterEach(cleanup);

describe('TrustChip black-mix note', () => {
  it('says in one plain sentence that black+colour mixes are the least accurate', async () => {
    const user = userEvent.setup();
    render(<TrustChip trust={trust} blackMix />);
    await user.click(screen.getByRole('button', { name: 'Estimate' }));
    const n = screen.getByTestId('trust-note-black-mix');
    expect(n.textContent).toBe(BLACK_MIX_MESSAGE);
    expect(BLACK_MIX_MESSAGE).not.toMatch(/role/i);
    expect(BLACK_MIX_MESSAGE.split('. ')).toHaveLength(1);
  });
  it('is absent without such a recipe', async () => {
    const user = userEvent.setup();
    render(<TrustChip trust={trust} />);
    await user.click(screen.getByRole('button', { name: 'Estimate' }));
    expect(screen.queryByTestId('trust-note-black-mix')).toBeNull();
  });
});
