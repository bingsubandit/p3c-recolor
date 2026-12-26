// 0B-C: the owner's 2026-12-10 fit is not reachable on normal paths; it is an explicit calibration file that the
// public import path (parseCalibration, calibrationCompatibility, applyCalibration) turns back into the old table.
// these tests are about the old built-in spools: their set and its shipped table
import '../helpers/oldTable';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, beforeEach } from 'vitest';
import {
  applyCalibration,
  currentCalibration,
  currentModel,
  currentTable,
  parseCalibration,
} from '../../src/lib/calibration/store';
import { builtinModel, ownerTable } from '../fixtures/historical/ownerFit';
import * as Sets from '../../src/lib/sets';
import { BUILTIN_SET } from '../../src/lib/filaments';

const FILE = new URL(
  '../../../project/calibrations/owner-p3c-2026-12-10.json',
  import.meta.url,
);
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};
afterEach(async () => {
  await Sets.resetSetupForTests({ old: true });
});

beforeEach(async () => {
  await Sets.resetSetupForTests({ old: true });
});

describe('owner calibration file', () => {
  const text = readFileSync(FILE, 'utf8');

  it('is for the built-in CMYKW set, the P3C, and says where it comes from', async () => {
    const c = parseCalibration(text, 5);
    expect(c.meta.provenance).toBe('historical owner fit, 2026-12-10');
    expect(c.meta.printer).toBe('bambu-p3c');
    // made with the built-in set's nominal C, M, Y hexes, before the FOGRA39 stand-ins: still matched to it
    expect(c.meta.identity).toContain('#0086d6');
    expect(c.meta.identity).not.toBe(Sets.setIdentity(BUILTIN_SET));
    expect(Sets.calibrationCompatibility(c)).toEqual({ ok: true });
  });

  it('importing it reproduces the old built-in table and model', async () => {
    expect(currentCalibration()).toBeNull();
    const ticket = Sets.captureTicket();
    const c = parseCalibration(text, 5);
    expect(await applyCalibration(c, false, ticket.cal)).toBe(true);
    const t = currentTable();
    expect(t.recipes.length).toBe(ownerTable.recipes.length);
    t.recipes.forEach((r, i) => {
      expect(r.c).toEqual(ownerTable.recipes[i].c);
      expect(r.r).toEqual(ownerTable.recipes[i].r);
      expect(r.lin[0]).toEqual(ownerTable.recipes[i].lin[0]); // the 90 degree column, identical
    });
    expect(currentModel().rback).toBe(builtinModel().rback);
    expect(currentModel().rback).toBeCloseTo(0.9349, 4);
  });

  it('a file for other filaments is refused', async () => {
    const c = parseCalibration(text, 5);
    c.meta.identity = 'something else';
    expect(Sets.calibrationCompatibility(c).ok).toBe(false);
  });
});
