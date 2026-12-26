// What importing the owner's Dec 10 fit through the calibration dialog's import path does to the built-in set's
// per-filament calibration status (the same steps as CalibrationDialog.importCal).
// these tests are about the old built-in spools: their set and its shipped table
import '../helpers/oldTable';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyCalibration,
  parseCalibration,
} from '../../src/lib/calibration/store';
import '../fixtures/historical/ownerFit';
import * as Sets from '../../src/lib/sets';

const FILE = new URL(
  '../../../project/calibrations/owner-p3c-2026-12-10.json',
  import.meta.url,
);
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};
beforeEach(async () => {
  await Sets.resetSetupForTests({ old: true });
});
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests({ old: true });
});

describe('owner calibration file through the calibration dialog import path', () => {
  it('makes the built-in set show 5 of 5 calibrated', async () => {
    const text = readFileSync(FILE, 'utf8');
    expect(Sets.calibrationStatus().filter((s) => s.calibrated)).toHaveLength(
      0,
    );
    // the same steps as CalibrationDialog.importCal
    const ticket = Sets.captureTicket();
    const c = parseCalibration(text, Sets.activeSet().filaments.length);
    expect(Sets.calibrationCompatibility(c)).toEqual({ ok: true });
    await Sets.recordFit(c.model, undefined, c.roofWeight, ticket, {
      fittedAt: c.meta.fittedAt,
      printer: c.meta.printer,
      source: 'import',
    });
    expect(await applyCalibration(c, true, ticket.cal)).toBe(true);
    const st = Sets.calibrationStatus();
    expect(st.map((s) => s.calibrated)).toEqual([true, true, true, true, true]);
  });
});
