// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SetupPanel } from '../../src/components/SetupPanel';
import type { SetupStatus } from '../../src/lib/setupStatus';
import { BLACK_MIX_MESSAGE } from '../../src/lib/setNotes';
import type { Trust } from '../../src/lib/trust';

const trust: Trust = {
  kind: 'estimate',
  label: 'Estimate',
  detail: 'Rough.',
  estimatedSlots: [],
};

afterEach(cleanup);

const status: SetupStatus = {
  kind: 'estimate',
  setName: 'Starter set',
  words: 'Estimate',
  symbol: 'estimate',
  tone: 'warn',
  spools: [],
  action: null,
};

function open(t: Trust, blackMix = false) {
  render(
    <SetupPanel
      cal={[]}
      status={status}
      trust={t}
      blackMix={blackMix}
      onClose={() => undefined}
      onCalibrate={() => undefined}
      onAction={() => undefined}
      onSave={() => undefined}
      onLoad={() => undefined}
      onClear={() => undefined}
      onRestore={() => undefined}
      onMessage={() => undefined}
    />,
  );
  fireEvent.click(screen.getByTestId('setup-status'));
}

describe('Setup: black-mix note', () => {
  it('says in one plain sentence that black+colour mixes are the least accurate', () => {
    open(trust, true);
    const n = screen.getByTestId('trust-note-black-mix');
    expect(n.textContent).toBe(BLACK_MIX_MESSAGE);
    expect(BLACK_MIX_MESSAGE).not.toMatch(/role/i);
    expect(BLACK_MIX_MESSAGE.split('. ')).toHaveLength(1);
  });
  it('is absent without such a recipe', () => {
    open(trust);
    expect(screen.queryByTestId('trust-note-black-mix')).toBeNull();
  });
});

describe('Setup: about this status', () => {
  const estimateDetail =
    'The preview is guessed from each filament’s published colour and transparency (TD). It is a good first look.';
  it('says what the estimate rests on once, and offers Calibrate', () => {
    const est: Trust = { ...trust, detail: estimateDetail };
    open(est);
    const pop =
      screen
        .getByRole('dialog', { name: 'Setup' })
        .querySelector('.about')?.textContent ?? '';
    expect(pop.split('published colour')).toHaveLength(2);
    expect(pop).not.toMatch(/role/i);
    expect(screen.getByTestId('setup-calibrate')).toBeTruthy();
  });
});
