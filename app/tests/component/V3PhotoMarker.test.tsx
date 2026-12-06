// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { V3PhotoMarker } from '../../src/components/V3PhotoMarker';
import { platePrimeDescriptor } from '../../src/lib/calibration/v3/clicks';
import { project } from '../../src/lib/calibration/v3/camera';
import {
  cmykwPlan,
  exactClicks,
  sceneCamera,
} from '../../src/lib/calibration/v3/synth';
import './setup';

const plan = cmykwPlan();
const plate = platePrimeDescriptor(plan);
const slot = plate.slots.find((s) => s.key === 'A_F')!;
const { cam, width: W, height: H } = sceneCamera(plan, 'F', { piece: 0 });
const exact = exactClicks(plan, 'F', cam, 0);

beforeEach(() => {
  const ctx = new Proxy({ canvas: null } as Record<string, unknown>, {
    get: (t, k: string) =>
      k in t
        ? t[k]
        : k === 'getImageData'
          ? () => ({
              width: W,
              height: H,
              data: new Uint8ClampedArray(W * H * 4).fill(128),
            })
          : () => undefined,
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as never,
  );
  vi.spyOn(
    HTMLCanvasElement.prototype,
    'getBoundingClientRect',
  ).mockReturnValue({
    left: 0,
    top: 0,
    width: W,
    height: H,
    right: W,
    bottom: H,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  vi.stubGlobal('createImageBitmap', async () => ({
    width: W,
    height: H,
    close: () => undefined,
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function load() {
  const user = userEvent.setup();
  render(<V3PhotoMarker plate={plate} slot={slot} />);
  await user.upload(
    screen.getByLabelText('Choose photo for A_F'),
    new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
  );
  const canvas = await waitFor(() => {
    const c = document.querySelector('canvas');
    if (!c) throw new Error('no canvas');
    return c;
  });
  return { user, canvas };
}
const clickAt = (c: Element, x: number, y: number) =>
  fireEvent.pointerDown(c, {
    clientX: x,
    clientY: y,
    pointerId: 1,
    altKey: true,
  });

describe('V3PhotoMarker', () => {
  it('asks for the corners one at a time with a diagram, then the check corners', async () => {
    const { canvas } = await load();
    expect(screen.getByText(/Corner 1 of 6/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /corner 1 is next/ })).toBeTruthy();
    clickAt(canvas, exact[0].px.x, exact[0].px.y);
    expect(screen.getByText(/Corner 2 of 6/)).toBeTruthy();
    for (let i = 1; i < 6; i++) clickAt(canvas, exact[i].px.x, exact[i].px.y);
    expect(screen.getByText(/Check corner 1 of 2/)).toBeTruthy();
  });

  it('fits after six points, shows windows and the check-point errors, and warns with what to re-click', async () => {
    const { canvas } = await load();
    for (const c of exact) clickAt(canvas, c.px.x, c.px.y);
    await screen.findByText(/windows drawn/);
    const [a, b] = plate.checks(slot).map((w) => project(cam, w));
    clickAt(canvas, a.x, a.y);
    clickAt(canvas, b.x + 6, b.y);
    const q = screen.getByTestId('quality-A_F');
    expect(q.textContent).toMatch(/c1 0\.\d+ px, c2 [5-7]\.\d+ px/);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/check corner 2 lands/);
    expect(alert.textContent).toMatch(/re-click check corner 2/);
  });

  it('is quiet when both checks are within 1.5 px', async () => {
    const { canvas } = await load();
    for (const c of exact) clickAt(canvas, c.px.x, c.px.y);
    for (const w of plate.checks(slot)) {
      const p = project(cam, w);
      clickAt(canvas, p.x + 0.5, p.y);
    }
    await screen.findByTestId('quality-ok');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('undo removes the last point (button and Ctrl+Z)', async () => {
    const { user, canvas } = await load();
    clickAt(canvas, exact[0].px.x, exact[0].px.y);
    clickAt(canvas, exact[1].px.x, exact[1].px.y);
    expect(screen.getByText(/Corner 3 of 6/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText(/Corner 2 of 6/)).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId('slot-A_F'), {
      key: 'z',
      ctrlKey: true,
    });
    expect(screen.getByText(/Corner 1 of 6/)).toBeTruthy();
  });

  it('shows the loupe while placing, offset above the finger for touch', async () => {
    const { canvas } = await load();
    fireEvent.pointerMove(canvas, {
      clientX: 100,
      clientY: 400,
      pointerType: 'touch',
      pointerId: 1,
    });
    const l = screen.getByLabelText(/Magnified view/);
    expect(l.style.top).toBe('200px');
  });

  it('excludes one window with a reason; "other" needs text', async () => {
    const { user, canvas } = await load();
    for (const c of exact) clickAt(canvas, c.px.x, c.px.y);
    await screen.findByText(/windows drawn/);
    await user.selectOptions(
      screen.getByLabelText('Window to exclude'),
      'F:wall:0',
    );
    await user.selectOptions(
      screen.getByLabelText('Exclusion reason'),
      'other',
    );
    await user.click(screen.getByRole('button', { name: 'Exclude window' }));
    expect(screen.queryByTestId('exclusions')).toBeNull();
    await user.type(screen.getByLabelText('Other reason'), 'fingerprint');
    await user.click(screen.getByRole('button', { name: 'Exclude window' }));
    expect(screen.getByTestId('exclusions').textContent).toMatch(
      /F:wall:0: other \(fingerprint\)/,
    );
  });
});
