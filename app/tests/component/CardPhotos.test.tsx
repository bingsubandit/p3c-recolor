// @vitest-environment jsdom
// Several photos of one card: each has its own marker, the cells are combined, the spread is reported.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeasuredNub } from '../../src/lib/calibration/measure';
import { planCard } from '../../src/lib/calibration/card';
import './setup';

// a stand-in marker: its button reports cell 0 with a value that depends on which photo it is (by its label)
vi.mock('../../src/components/CardMarker', () => ({
  CardMarker: (p: {
    canvasLabel?: string;
    onMeasured: (m: MeasuredNub[]) => void;
  }) => (
    <button
      onClick={() => {
        const v = p.canvasLabel?.startsWith('Extra photo 3')
          ? 0.9
          : p.canvasLabel?.startsWith('Extra photo 2')
            ? 0.3
            : 0.2;
        p.onMeasured([{ index: 0, raw: [v, v, v], lin: [v, v, v] }]);
      }}
    >
      {p.canvasLabel}
    </button>
  ),
}));

import { CardPhotos } from '../../src/components/CardPhotos';
import { PHOTO_WARN_AFTER } from '../../src/lib/calibration/photoBudget';

afterEach(cleanup);

describe('CardPhotos', () => {
  it('adds a second and a third photo (and more, no cap), and passes the combined cells and the spread on', async () => {
    const user = userEvent.setup();
    const got: MeasuredNub[][] = [];
    const spreads: Map<number, number>[] = [];
    render(
      <CardPhotos
        plan={planCard()}
        onMeasured={(n) => got.push(n)}
        onSpread={(s) => spreads.push(s)}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Photo of the card' }));
    expect(got.at(-1)![0].lin).toEqual([0.2, 0.2, 0.2]);
    const add = () => screen.getByRole('button', { name: /Add another photo/ });
    await user.click(add());
    await user.click(screen.getByRole('button', { name: /^Extra photo 2/ }));
    // geometric mean in log light (Dec 15; old: arithmetic mean 0.25)
    expect(got.at(-1)![0].lin[0]).toBeCloseTo(Math.sqrt(0.2 * 0.3));
    expect(spreads.at(-1)!.get(0)).toBeGreaterThan(0);
    await user.click(add());
    await user.click(screen.getByRole('button', { name: /^Extra photo 3/ }));
    // old: the median of 0.2, 0.3, 0.9 (0.3). One cell cannot tell the lighting scatter from its own outlier (sigma_b is
    // pooled over cells), so no value is clipped and the centre is the log mean, the geometric mean 0.378
    expect(got.at(-1)![0].lin[0]).toBeCloseTo(Math.cbrt(0.2 * 0.3 * 0.9));
    // no cap: the button stays; a soft warning (never a refusal) comes only above PHOTO_WARN_AFTER photos
    expect(add()).toBeTruthy();
    for (let n = 4; n <= PHOTO_WARN_AFTER; n++) await user.click(add());
    expect(screen.queryByTestId('photo-count-warning')).toBeNull();
    await user.click(add());
    expect(screen.getByTestId('photo-count-warning').textContent).toContain(
      `${PHOTO_WARN_AFTER + 1} photos`,
    );
    expect(add()).toBeTruthy();
  });
});
