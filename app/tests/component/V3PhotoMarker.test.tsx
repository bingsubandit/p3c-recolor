// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createRef } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  V3PhotoMarker,
  type MarkerControl,
  type MarkerState,
} from '../../src/components/V3PhotoMarker';
import { platePrimeDescriptor } from '../../src/lib/calibration/v3/clicks';
import { project } from '../../src/lib/calibration/v3/camera';
import {
  cmykwPlan,
  exactClicks,
  sceneCamera,
} from '../../src/lib/calibration/v3/synth';
import { BUILD_ID } from '../../src/lib/buildId';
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
// a plain click: press and release at the same point (Alt: no corner snap, the point is exactly where it was released)
const ev = (x: number, y: number, extra = {}) => ({
  clientX: x,
  clientY: y,
  pointerId: 1,
  altKey: true,
  ...extra,
});
const clickAt = (c: Element, x: number, y: number) => {
  fireEvent.pointerDown(c, ev(x, y));
  fireEvent.pointerUp(c, ev(x, y));
};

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

  it('shows the loupe while pressing, offset above the finger for touch, and hides it on release', async () => {
    const { canvas } = await load();
    expect(screen.queryByLabelText(/Magnified view/)).toBeNull();
    fireEvent.pointerDown(canvas, ev(100, 400, { pointerType: 'touch' }));
    const l = screen.getByLabelText(/Magnified view/);
    // 200 px loupe, 28 px above the finger, centred on it
    expect(l.style.top).toBe('172px');
    expect(l.style.left).toBe('4px');
    fireEvent.pointerUp(canvas, ev(100, 400, { pointerType: 'touch' }));
    expect(screen.queryByLabelText(/Magnified view/)).toBeNull();
  });

  it('flips the loupe beside the finger near the top edge', async () => {
    const { canvas } = await load();
    fireEvent.pointerDown(canvas, ev(500, 50, { pointerType: 'touch' }));
    const l = screen.getByLabelText(/Magnified view/);
    expect(l.style.left).toBe('540px');
  });

  it('nothing is placed until release; release places at the release point, not the press point', async () => {
    const { canvas } = await load();
    const [t0] = exact;
    fireEvent.pointerDown(canvas, ev(t0.px.x + 30, t0.px.y + 30));
    expect(screen.getByText(/Corner 1 of 6/)).toBeTruthy();
    fireEvent.pointerMove(canvas, ev(t0.px.x, t0.px.y));
    fireEvent.pointerUp(canvas, ev(t0.px.x, t0.px.y));
    expect(screen.getByText(/Corner 2 of 6/)).toBeTruthy();
    for (let i = 1; i < 6; i++) clickAt(canvas, exact[i].px.x, exact[i].px.y);
    // exact clicks fit exactly: the first one went where it was released
    const q = await screen.findByTestId('quality-A_F');
    expect(q.textContent).toMatch(/RMS 0\.0\d px/);
  });

  it('Escape, or leaving the photo, cancels the placement', async () => {
    const { canvas } = await load();
    fireEvent.pointerDown(canvas, ev(100, 100));
    fireEvent.keyDown(screen.getByTestId('slot-A_F'), { key: 'Escape' });
    expect(screen.queryByLabelText(/Magnified view/)).toBeNull();
    fireEvent.pointerUp(canvas, ev(100, 100));
    expect(screen.getByText(/Corner 1 of 6/)).toBeTruthy();
    fireEvent.pointerDown(canvas, ev(100, 100));
    fireEvent.pointerMove(canvas, ev(W + 50, 100));
    fireEvent.pointerUp(canvas, ev(W + 50, 100));
    expect(screen.queryByLabelText(/Magnified view/)).toBeNull();
    expect(screen.getByText(/Corner 1 of 6/)).toBeTruthy();
  });

  it('dragging a placed corner moves it to the release point (loupe shown meanwhile); Escape puts it back', async () => {
    const { canvas } = await load();
    for (let i = 0; i < 6; i++)
      clickAt(
        canvas,
        exact[i].px.x + (i === 2 ? 9 : 0),
        exact[i].px.y + (i === 2 ? 9 : 0),
      );
    // the misplaced corner 3 makes the camera fit poor
    const rms = async () =>
      Number(
        /RMS (\d+\.\d+) px/.exec(
          (await screen.findByTestId('quality-A_F')).textContent!,
        )![1],
      );
    expect(await rms()).toBeGreaterThan(1);
    const wrong = { x: exact[2].px.x + 9, y: exact[2].px.y + 9 };
    fireEvent.pointerDown(canvas, ev(wrong.x, wrong.y));
    expect(screen.getByLabelText(/Magnified view/)).toBeTruthy();
    fireEvent.pointerMove(canvas, ev(exact[2].px.x + 20, exact[2].px.y));
    fireEvent.keyDown(screen.getByTestId('slot-A_F'), { key: 'Escape' });
    expect(screen.queryByLabelText(/Magnified view/)).toBeNull();
    fireEvent.pointerDown(canvas, ev(wrong.x, wrong.y));
    fireEvent.pointerMove(canvas, ev(exact[2].px.x, exact[2].px.y));
    fireEvent.pointerUp(canvas, ev(exact[2].px.x, exact[2].px.y));
    expect(await rms()).toBeLessThan(0.1);
  });

  it('places exactly at the crosshair when the photo is shown zoomed and scrolled', async () => {
    const { canvas } = await load();
    // the canvas on screen: 2.5x, its top-left at (-300, -120): a point (x, y) of the image is at (-300 + 2.5x, -120 + 2.5y)
    vi.spyOn(
      HTMLCanvasElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({
      left: -300,
      top: -120,
      width: W * 2.5,
      height: H * 2.5,
      right: -300 + W * 2.5,
      bottom: -120 + H * 2.5,
      x: -300,
      y: -120,
      toJSON: () => ({}),
    });
    for (const c of exact)
      clickAt(canvas, -300 + 2.5 * c.px.x, -120 + 2.5 * c.px.y);
    await screen.findByText(/windows drawn/);
    expect(document.body.textContent).toMatch(/RMS 0\.0\d px/);
  });

  it('reports the step to a parent and follows place, undo and select', async () => {
    const states: MarkerState[] = [];
    const ctl = createRef<MarkerControl>();
    const user = userEvent.setup();
    render(
      <V3PhotoMarker
        plate={plate}
        slot={slot}
        onState={(s) => states.push(s)}
        controlRef={ctl}
      />,
    );
    await user.upload(
      screen.getByLabelText('Choose photo for A_F'),
      new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
    );
    const canvas = await waitFor(() => {
      const c = document.querySelector('canvas');
      if (!c) throw new Error('no canvas');
      return c;
    });
    const last = () => states[states.length - 1];
    expect(last().cur).toBe(0);
    clickAt(canvas, exact[0].px.x, exact[0].px.y); // place: advances by itself
    clickAt(canvas, exact[1].px.x, exact[1].px.y);
    expect(last().cur).toBe(2);
    expect(last().placed.slice(0, 3)).toEqual([true, true, false]);
    await user.click(screen.getByRole('button', { name: 'Undo' })); // undo: back
    expect(last().cur).toBe(1);
    clickAt(canvas, exact[1].px.x, exact[1].px.y);
    // press an existing corner: the step jumps to it
    fireEvent.pointerDown(canvas, ev(exact[0].px.x, exact[0].px.y));
    fireEvent.pointerUp(canvas, ev(exact[0].px.x, exact[0].px.y));
    expect(last().cur).toBe(0);
    expect(last().active).toBe(0);
    // continue: back to the first corner not placed
    act(() => ctl.current!.goTo(null));
    expect(last().cur).toBe(2);
    // place this corner again: it is asked for again, and the next press places it
    act(() => ctl.current!.replace(0));
    expect(last()).toMatchObject({ cur: 0, canUndo: true });
    expect(last().placed[0]).toBe(false);
    clickAt(canvas, exact[0].px.x, exact[0].px.y);
    expect(last().placed[0]).toBe(true);
    expect(last().cur).toBe(2);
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

  it('records the build id of the app in an exported click file', async () => {
    const { user, canvas } = await load();
    for (const c of exact) clickAt(canvas, c.px.x, c.px.y);
    await screen.findByText(/windows drawn/);
    const [a, b] = plate.checks(slot).map((w) => project(cam, w));
    clickAt(canvas, a.x, a.y);
    clickAt(canvas, b.x, b.y);
    let blob: Blob | undefined;
    URL.createObjectURL = ((x: Blob) => ((blob = x), 'blob:x')) as never;
    URL.revokeObjectURL = () => undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      () => undefined,
    );
    await user.click(screen.getByRole('button', { name: 'Export clicks' }));
    const file = JSON.parse(await blob!.text());
    expect(file.appVersion).toBe(BUILD_ID);
    expect(file.appVersion).not.toBe('0.0.0');
  });
});
