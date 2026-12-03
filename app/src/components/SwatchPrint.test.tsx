// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from '../lib/download';
import { planSwatch } from '../lib/calibration/swatch';
import { SwatchPrint } from './SwatchPrint';

vi.mock('../lib/download', () => ({
  saveFile: vi.fn(async (filename: string) => ({ filename })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const swatch = planSwatch([
  { id: 1, target: '#aabbcc', recipe: { slots: [1, 5], ratios: [0.4, 0.6] } },
  { id: 2, target: '#334455', recipe: { slots: [2, 3], ratios: [0.5, 0.5] } },
]);

describe('SwatchPrint', () => {
  it('downloads the 3mf and the legend', async () => {
    render(<SwatchPrint swatch={swatch} name="duck" onPhotograph={() => {}} />);
    fireEvent.click(screen.getByText("Print a swatch of this model's colors"));
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(2));
    const [a, b] = vi.mocked(saveFile).mock.calls;
    expect(a[0]).toBe('duck_swatch.3mf');
    expect((a[1] as Uint8Array).byteLength).toBeGreaterThan(1000);
    expect(b[0]).toBe('duck_swatch_legend.md');
    expect(b[1] as string).toContain('#aabbcc');
  });

  it('is disabled with nothing to print and opens the photo flow', () => {
    const open = vi.fn();
    const { rerender } = render(
      <SwatchPrint swatch={null} name="duck" onPhotograph={open} />,
    );
    expect(
      (
        screen.getByText(
          "Print a swatch of this model's colors",
        ) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    rerender(<SwatchPrint swatch={swatch} name="duck" onPhotograph={open} />);
    fireEvent.click(screen.getByText(/Photograph a printed swatch/));
    expect(open).toHaveBeenCalled();
  });
});
