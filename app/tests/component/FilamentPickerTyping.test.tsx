// @vitest-environment jsdom
// WebKit can run the full list's promise between two listeners of the search field's `input` event: the capture
// listener React has on the root, then the microtasks, then the listener that calls onChange. jsdom cannot do
// that by itself, so the test does it: it delivers the list from a capture listener and runs React's microtasks
// there.
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FilamentPicker } from '../../src/components/FilamentPicker';
import type { SetFilament } from '../../src/lib/filaments';
import './setup';

const page = vi.hoisted(() => {
  const microtasks: (() => void)[] = [];
  const real = globalThis.queueMicrotask;
  const state = {
    hold: false,
    microtasks,
    arrive: undefined as ((entries: unknown[]) => void) | undefined,
  };
  // before React loads: it keeps the function it finds
  globalThis.queueMicrotask = (f) =>
    state.hold ? void microtasks.push(f) : real(f);
  return state;
});
vi.mock(import('../../src/lib/filaments/openprinttag'), async (original) => ({
  ...(await original()),
  loadFullOpenPrintTag: () =>
    ({
      then: (ok: (entries: unknown[]) => void) => (page.arrive = ok),
    }) as never,
}));

afterEach(() => {
  page.hold = false;
});

const current = {
  slot: 5,
  name: 'White',
  hex: '#FFFFFF',
  td: 1,
} as SetFilament;

describe('FilamentPicker typing while the full list arrives', () => {
  it('keeps text that was entered when the list arrives inside the input event', async () => {
    render(
      <FilamentPicker
        slot={5}
        current={current}
        canRemove={false}
        onApply={vi.fn()}
        onRemove={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const box = screen.getByLabelText<HTMLInputElement>('Search filaments');
    // outside act, so that React schedules its work as in a browser
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    box.addEventListener(
      'input',
      () => {
        page.hold = true;
        page.arrive!([
          {
            brand: 'Late Brand',
            name: 'Jade White',
            hex: '#FFFFFF',
            material: 'PLA',
            multiColor: false,
          },
        ]);
        page.hold = false;
        for (const f of page.microtasks.splice(0)) f();
      },
      { capture: true, once: true },
    );
    // as a browser does on typing: the value changes without React's setter, then the event
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(box, 'Jade White');
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(box).toHaveValue('Jade White');
    expect(
      await screen.findByRole('button', { name: 'Late Brand Jade White' }),
    ).toBeInTheDocument();
    expect(box).toHaveValue('Jade White');
    vi.unstubAllGlobals();
  });
});
