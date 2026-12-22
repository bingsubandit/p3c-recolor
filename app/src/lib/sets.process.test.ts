import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Sets from './sets';
import { getLayerHeightMm, getSublayerMixing } from './optimizer';
import { P3C_PROFILE, type PrinterProfile } from './printers';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const fine: PrinterProfile = {
  ...P3C_PROFILE,
  id: 'fine-printer',
  builtin: undefined,
  template: {
    settings: { layer_height: ['0.12'], enable_mixed_color_sublayer: ['0'] },
    sliceInfo: '',
    filamentSettings: [],
    application: '',
  },
};

describe('the print process follows the active printer', () => {
  it('is set when a printer is activated, and back when the P3C is', async () => {
    await Sets.addPrinter(fine, true);
    expect(getLayerHeightMm()).toBe(0.12);
    expect(getSublayerMixing()).toBe(false);
    await Sets.selectPrinter(P3C_PROFILE.id);
    expect(getLayerHeightMm()).toBe(0.2);
    expect(getSublayerMixing()).toBe(true);
  });

  it('is in effect when the setup change is notified', async () => {
    const seen: [number, boolean][] = [];
    const off = Sets.subscribeSetup(() =>
      seen.push([getLayerHeightMm(), getSublayerMixing()]),
    );
    await Sets.addPrinter(fine, true);
    off();
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) expect(s).toEqual([0.12, false]);
  });
});
