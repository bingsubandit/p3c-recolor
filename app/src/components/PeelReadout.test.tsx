// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeelReadout, type PeelReadoutHandle } from './PeelReadout';

afterEach(cleanup);

const report = {
  traced: 12.4,
  straight: null,
  rest: 40,
  drawn: '8 layers · 12 triangles · 100x80',
  gpu: 'Test GPU',
};

describe('PeelReadout', () => {
  it('shows one line of times and, after a tap, the rest with a copy button', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const ref = createRef<PeelReadoutHandle>();
    const onTrace = vi.fn();
    const onSamples = vi.fn();
    const { container } = render(
      <PeelReadout
        ref={ref}
        trace
        onTrace={onTrace}
        samples={6}
        onSamples={onSamples}
      />,
    );
    expect(container.textContent).toBe('');
    act(() => ref.current!.show(report));
    expect(container.textContent).toBe('moving 12 ms · rest 40 ms');

    fireEvent.click(screen.getByRole('button'));
    const full =
      'moving traced 12 ms · moving straight - · rest 40 ms (per picture)\n6 samples per chord at rest, 6 moving · 8 layers · 12 triangles · 100x80\nTest GPU';
    expect(container.querySelector('output')!.textContent).toBe(full);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith(full);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Straight' }));
    expect(onTrace).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: '24 samples' }));
    expect(onSamples).toHaveBeenCalledWith(24);

    fireEvent.click(screen.getByRole('button', { name: /^moving/ }));
    expect(container.querySelector('output')).toBeNull();
  });

  it('shows a dash for a time not yet measured', () => {
    const ref = createRef<PeelReadoutHandle>();
    const { container } = render(
      <PeelReadout
        ref={ref}
        trace={false}
        onTrace={() => {}}
        samples={6}
        onSamples={() => {}}
      />,
    );
    act(() => ref.current!.show(report));
    expect(container.textContent).toBe('moving - · rest 40 ms');
  });

  it('is only a small button on a phone', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const ref = createRef<PeelReadoutHandle>();
    const { container } = render(
      <PeelReadout
        ref={ref}
        trace
        onTrace={() => {}}
        samples={24}
        onSamples={() => {}}
      />,
    );
    act(() => ref.current!.show(report));
    expect(container.textContent).toBe('ms');
    fireEvent.click(screen.getByRole('button'));
    expect(container.querySelector('output')!.textContent).toContain(
      'rest 40 ms',
    );
    vi.unstubAllGlobals();
  });
});
