// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Splitter } from '../../src/components/Splitter';
import './setup';

function setup(value = 400) {
  const onChange = vi.fn();
  const onReset = vi.fn();
  render(
    <main>
      <Splitter
        value={value}
        min={300}
        max={700}
        onChange={onChange}
        onReset={onReset}
      />
    </main>,
  );
  return { onChange, onReset, sep: screen.getByRole('separator') };
}

describe('Splitter', () => {
  it('exposes its value and range', () => {
    const { sep } = setup();
    expect(sep).toHaveAttribute('aria-valuenow', '400');
    expect(sep).toHaveAttribute('aria-valuemin', '300');
    expect(sep).toHaveAttribute('aria-valuemax', '700');
    expect(sep).toHaveAttribute('tabindex', '0');
  });
  it('arrow keys resize (left widens the right-hand panel), clamped; Home/End jump; Enter and double-click reset', () => {
    const { sep, onChange, onReset } = setup(690);
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(700);
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(674);
    fireEvent.keyDown(sep, { key: 'ArrowRight', shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith(626);
    fireEvent.keyDown(sep, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith(300);
    fireEvent.keyDown(sep, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith(700);
    fireEvent.keyDown(sep, { key: 'Enter' });
    expect(onReset).toHaveBeenCalledTimes(1);
    fireEvent.doubleClick(sep);
    expect(onReset).toHaveBeenCalledTimes(2);
  });
  it('dragging sets the width from the distance to the right edge, clamped', () => {
    const { sep, onChange } = setup();
    const main = sep.parentElement!;
    main.getBoundingClientRect = () => ({ right: 1000 }) as DOMRect;
    sep.setPointerCapture = vi.fn();
    sep.releasePointerCapture = vi.fn();
    sep.hasPointerCapture = () => true;
    fireEvent.pointerDown(sep, { pointerId: 1, clientX: 600 });
    fireEvent.pointerMove(sep, { pointerId: 1, clientX: 650 });
    expect(onChange).toHaveBeenLastCalledWith(350);
    fireEvent.pointerMove(sep, { pointerId: 1, clientX: 100 });
    expect(onChange).toHaveBeenLastCalledWith(700);
    fireEvent.pointerMove(sep, { pointerId: 1, clientX: 990 });
    expect(onChange).toHaveBeenLastCalledWith(300);
    fireEvent.pointerUp(sep, { pointerId: 1 });
    onChange.mockClear();
    fireEvent.pointerMove(sep, { pointerId: 1, clientX: 800 });
    expect(onChange).not.toHaveBeenCalled();
  });
  it('a panel on the left: dragging and the arrows grow it to the right', () => {
    const onChange = vi.fn();
    render(
      <main>
        <Splitter
          side="left"
          label="Resize palette"
          value={300}
          min={272}
          max={480}
          onChange={onChange}
          onReset={vi.fn()}
        />
      </main>,
    );
    const sep = screen.getByRole('separator', { name: 'Resize palette' });
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(316);
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(284);
    sep.parentElement!.getBoundingClientRect = () => ({ left: 10 }) as DOMRect;
    sep.setPointerCapture = vi.fn();
    fireEvent.pointerDown(sep, { pointerId: 1, clientX: 310 });
    fireEvent.pointerMove(sep, { pointerId: 1, clientX: 410 });
    expect(onChange).toHaveBeenLastCalledWith(400);
    fireEvent.pointerMove(sep, { pointerId: 1, clientX: 900 });
    expect(onChange).toHaveBeenLastCalledWith(480);
  });
});
