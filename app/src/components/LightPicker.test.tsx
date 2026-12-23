// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LightDial, dialDir, dialPoint } from './LightPicker';

afterEach(cleanup);

describe('LightDial', () => {
  it('maps points and directions both ways', () => {
    for (const d of [
      { az: 0, el: 45 },
      { az: 90, el: 10 },
      { az: -135, el: 70 },
    ]) {
      const p = dialPoint(d);
      const b = dialDir(p.x, p.y);
      expect(b.az).toBeCloseTo(d.az, 9);
      expect(b.el).toBeCloseTo(d.el, 9);
    }
    // centre is straight up, a point past the rim is clamped to the horizon
    expect(dialDir(0, 0).el).toBe(90);
    expect(dialDir(500, 0).el).toBeCloseTo(0, 9);
  });

  it('nudges with the arrow keys and resets on double click', () => {
    const onChange = vi.fn();
    const onReset = vi.fn();
    render(
      <LightDial
        dir={{ az: 0, el: 40 }}
        onChange={onChange}
        onReset={onReset}
      />,
    );
    const dial = screen.getByRole('slider', { name: 'Light direction' });
    fireEvent.keyDown(dial, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith({ az: 10, el: 40 });
    fireEvent.keyDown(dial, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith({ az: 0, el: 50 });
    fireEvent.doubleClick(dial);
    expect(onReset).toHaveBeenCalled();
  });
});
