// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { settleSheet, Sheet, type SheetSnap } from '../../src/ui/Sheet';
import './setup';

// jsdom has no layout: the sheet's parent is 800 high, it rests low at 128, and is as high as its snap says
const HEIGHTS = { peek: 128, half: 400, full: 792 };

function Harness({
  onDismiss,
  docked,
}: {
  onDismiss?: () => void;
  docked?: boolean;
}) {
  const [snap, setSnap] = useState<SheetSnap>('half');
  return (
    <div
      ref={(el) => {
        if (el)
          Object.defineProperty(el, 'clientHeight', {
            value: 800,
            configurable: true,
          });
      }}
    >
      <Sheet snap={snap} onSnap={setSnap} onDismiss={onDismiss} docked={docked}>
        <header data-sheet-grip>
          <h2>Palette</h2>
          <button type="button">Sort</button>
        </header>
        <output>{snap}</output>
      </Sheet>
    </div>
  );
}

function setup(props: Parameters<typeof Harness>[0] = {}) {
  const view = render(<Harness {...props} />);
  const sheet = view.container.querySelector<HTMLDivElement>('.ui-sheet')!;
  Object.defineProperty(sheet, 'offsetHeight', {
    get: () =>
      parseFloat(sheet.style.height) ||
      HEIGHTS[sheet.dataset.snap as SheetSnap],
  });
  Object.defineProperty(
    view.container.querySelector('.ui-sheet-probe')!,
    'offsetHeight',
    { value: HEIGHTS.peek },
  );
  const state = () => view.container.querySelector('output')!.textContent;
  return { sheet, state };
}

/** A drag from `from` to `to` (screen y) over `ms`, lifted at once or after a rest. */
function drag(on: Element, from: number, to: number, ms: number, rest = 0) {
  const at = (type: string, y: number, t: number) => {
    const e = new MouseEvent(type, { bubbles: true, clientY: y, button: 0 });
    Object.defineProperties(e, {
      pointerId: { value: 1 },
      timeStamp: { value: 1000 + t },
    });
    fireEvent(on, e);
  };
  at('pointerdown', from, 0);
  at('pointermove', (from + to) / 2, ms / 2);
  at('pointermove', to, ms);
  at('pointerup', to, ms + rest);
}

const handle = () => screen.getByRole('button', { name: /^Panel height:/ });

describe('settleSheet', () => {
  it('goes to the nearest height when slow and to the next one when flicked', () => {
    expect(settleSheet(580, 0, HEIGHTS)).toBe('half');
    expect(settleSheet(610, 0, HEIGHTS)).toBe('full');
    expect(settleSheet(420, 1, HEIGHTS)).toBe('full');
    expect(settleSheet(380, -1, HEIGHTS)).toBe('peek');
    expect(settleSheet(100, -1, HEIGHTS)).toBe('peek');
  });

  it('dismisses a temporary sheet dragged or flicked away', () => {
    expect(settleSheet(60, 0, HEIGHTS, true)).toBeNull();
    expect(settleSheet(110, -1, HEIGHTS, true)).toBeNull();
    expect(settleSheet(110, 0, HEIGHTS, true)).toBe('peek');
    expect(settleSheet(380, -1, HEIGHTS, true)).toBe('peek');
  });
});

describe('Sheet', () => {
  it('a tap on the handle goes between half and full', async () => {
    const user = userEvent.setup();
    const { state } = setup();
    await user.click(handle());
    expect(state()).toBe('full');
    expect(handle()).toHaveAccessibleName('Panel height: full');
    await user.click(handle());
    expect(state()).toBe('half');
  });

  it('the arrow keys step through the heights, Home and End go to the ends', async () => {
    const user = userEvent.setup();
    const { state } = setup();
    handle().focus();
    await user.keyboard('{ArrowDown}');
    expect(state()).toBe('peek');
    await user.keyboard('{ArrowDown}');
    expect(state()).toBe('peek');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(state()).toBe('full');
    await user.keyboard('{End}');
    expect(state()).toBe('peek');
    await user.keyboard('{Home}');
    expect(state()).toBe('full');
  });

  it('follows a slow drag and settles at the nearest height', () => {
    const { sheet, state } = setup();
    drag(handle(), 400, 80, 900, 300);
    expect(state()).toBe('full');
    expect(sheet.style.height).toBe('');
    drag(handle(), 10, 650, 900, 300);
    expect(state()).toBe('peek');
  });

  it('respects a flick, from the handle and from a grip area but not from a control in it', () => {
    const { state } = setup();
    drag(screen.getByRole('heading'), 400, 340, 50);
    expect(state()).toBe('full');
    drag(handle(), 10, 80, 50);
    expect(state()).toBe('half');
    drag(screen.getByRole('button', { name: 'Sort' }), 400, 100, 50);
    expect(state()).toBe('half');
  });

  it('dismisses when temporary: flicked down from low, by the down key or Escape', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    setup({ onDismiss });
    drag(handle(), 400, 760, 100);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    handle().focus();
    await user.keyboard('{End}{ArrowDown}{Escape}');
    expect(onDismiss).toHaveBeenCalledTimes(3);
  });

  it('docked at the side it has no handle and does not drag', () => {
    const { sheet } = setup({ docked: true });
    expect(screen.queryByRole('button', { name: /^Panel height/ })).toBeNull();
    drag(screen.getByRole('heading'), 400, 100, 50);
    expect(sheet.style.height).toBe('');
    expect(sheet).toHaveClass('docked');
  });
});
