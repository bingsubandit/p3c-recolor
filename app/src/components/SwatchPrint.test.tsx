// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from '../lib/download';
import { planSwatch } from '../lib/calibration/swatch';
import { saveSwatch, swatchHint } from './SwatchPrint';

vi.mock('../lib/download', () => ({
  saveFile: vi.fn(async (filename: string) => ({ filename })),
}));

afterEach(() => {
  vi.clearAllMocks();
});

const swatch = planSwatch([
  { id: 1, target: '#aabbcc', recipe: { slots: [1, 5], ratios: [0.4, 0.6] } },
  { id: 2, target: '#334455', recipe: { slots: [2, 3], ratios: [0.5, 0.5] } },
]);

describe('swatch print', () => {
  it('downloads the 3mf alone and says where it went', async () => {
    const msg = await saveSwatch(swatch!, 'duck');
    expect(saveFile).toHaveBeenCalledTimes(1);
    const [a] = vi.mocked(saveFile).mock.calls;
    expect(a[0]).toBe('duck_swatch.3mf');
    expect((a[1] as Uint8Array).byteLength).toBeGreaterThan(1000);
    expect(msg).toBe('Saved duck_swatch.3mf.');
  });

  it('reports a cancelled download', async () => {
    vi.mocked(saveFile).mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: 'declined' }),
    );
    expect(await saveSwatch(swatch!, 'duck')).toBe('Download cancelled.');
  });

  it('the hint counts the mixes, or says there is nothing to print', () => {
    expect(swatchHint(swatch)).toContain(`${swatch!.entries.length} mixes`);
    expect(swatchHint(null)).toBe('No mixes to print yet.');
  });
});
