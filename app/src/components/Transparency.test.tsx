// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transparency } from '../lib/palette';
import type { Row } from './PalettePanel';
import { TransparencyControl } from './Transparency';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The control with its setting kept as the app keeps it: what it sends comes back as the row's. */
function setup(first: Transparency) {
  const sent: (number | undefined)[] = [];
  let kept: Transparency | undefined = first;
  function Host() {
    const [t, set] = useState<Transparency | undefined>(first);
    const row = { id: 1, target: '#4F8FD0', transparency: t } as Row;
    return (
      <TransparencyControl
        row={row}
        onChange={(_, next) => {
          sent.push(next?.percent);
          kept = next;
          set(next);
        }}
      />
    );
  }
  render(<Host />);
  const slider = screen.getByRole<HTMLInputElement>('slider');
  const move = (v: number) =>
    fireEvent.change(slider, { target: { value: String(v) } });
  const frame = () => act(() => void vi.advanceTimersToNextFrame());
  return { sent, slider, move, frame, kept: () => kept };
}

describe('TransparencyControl', () => {
  it('sends the value while the thumb is dragged, without a rest or a release', () => {
    const { sent, move, frame, slider } = setup({ kind: 'clear', percent: 80 });
    // never at rest: the next move comes a frame later
    for (const v of [60, 40, 20]) {
      move(v);
      frame();
    }
    expect(sent).toEqual([60, 40, 20]);
    expect(slider.value).toBe('20');
  });

  it('keeps the newest of several moves within one frame', () => {
    const { sent, move, frame } = setup({ kind: 'clear', percent: 80 });
    move(60);
    move(40);
    frame();
    expect(sent).toEqual([40]);
  });

  it('keeps the thickness when a drag passes 0', () => {
    const { move, frame, kept } = setup({
      kind: 'clear',
      percent: 80,
      thicknessMm: 3,
    });
    move(0);
    frame();
    expect(kept()).toBeUndefined();
    move(30);
    frame();
    expect(kept()).toEqual({ kind: 'clear', percent: 30, thicknessMm: 3 });
  });

  it('waits for a typed number to be whole', () => {
    const { sent } = setup({ kind: 'clear', percent: 80 });
    const field = screen.getByLabelText('Transparency in percent');
    fireEvent.change(field, { target: { value: '5' } });
    act(() => void vi.advanceTimersByTime(100));
    fireEvent.change(field, { target: { value: '50' } });
    expect(sent).toEqual([]);
    act(() => void vi.advanceTimersByTime(150));
    expect(sent).toEqual([50]);
  });
});
