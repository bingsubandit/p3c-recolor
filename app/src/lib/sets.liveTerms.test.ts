// Two things the present stored data must keep right, since neither can be recovered later.
import '../../tests/legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// no table is baked here: only which fits are stored, and under which terms
vi.mock('./filaments', async (orig) => {
  const m = await orig<typeof import('./filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from './sets';
import * as Cal from './calibration/store';
import { calibrations } from './calibration/recordStore';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { installFakeIdb } from '../../tests/helpers/fakeIdb';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const DIR = resolve(__dirname, '../../tests/fixtures/calstore');

async function install(name: string): Promise<void> {
  const f = JSON.parse(readFileSync(resolve(DIR, `${name}.json`), 'utf8')) as {
    local: Record<string, string>;
    idb: Record<string, string>;
  };
  await Sets.resetSetupForTests();
  mem.clear();
  stores.get('kv')?.clear();
  for (const [k, v] of Object.entries(f.local)) mem.set(k, v);
  if (!stores.has('kv')) stores.set('kv', new Map());
  for (const [k, v] of Object.entries(f.idb)) stores.get('kv')!.set(k, v);
  await Sets.restoreSetup();
}

const day = (d: number) => `2026-12-${d}T12:00:00.000Z`;
async function calibrate(at: string, ri: number) {
  const m = Cal.currentModel();
  m.filaments = m.filaments.map((f) => ({ ...f, alb: [0.2, 0.2, 0.2] }));
  Object.assign(m, { rback: ri, ri });
  await Sets.recordFit(m, undefined, undefined, undefined, { fittedAt: at });
}

beforeEach(() => vi.restoreAllMocks());

describe('forgetting', () => {
  it('keeps with each forgotten fit the terms it was made under', async () => {
    await install('one-set');
    await Sets.selectSet('one');
    await calibrate(day(10), 0.6);
    await Sets.resetActiveCalibration();
    await calibrate(day(20), 0.571);
    await Sets.resetActiveCalibration();
    const at = (d: number) =>
      calibrations().records.filter((r) => r.fittedAt === day(d));
    expect(at(10).map((r) => r.shared?.ri)).toEqual([0.6]);
    expect(at(20).map((r) => r.shared?.ri)).toEqual([0.571]);
  });

  it('uses the terms of a forgotten calibration when its file is loaded again', async () => {
    await install('one-set');
    await Sets.selectSet('one');
    await calibrate(day(10), 0.6);
    const file = JSON.stringify(
      Cal.toFile({
        model: Sets.composeModel(Sets.activeSet()),
        table: Cal.currentTable(),
        meta: { fittedAt: day(10), identity: Sets.setIdentity() },
      }),
    );
    await Sets.resetActiveCalibration();
    await calibrate(day(20), 0.571);
    await Sets.resetActiveCalibration();
    await Sets.importCalibration(Cal.parseCalibration(file));
    expect(Sets.composeModel(Sets.activeSet()).ri).toBe(0.6);
  });
});

describe('a calibration file of a set with mixed shared terms', () => {
  it('does not record its converted albedos as measurements', async () => {
    await install('mixed-terms');
    const mixed = Sets.allSets().find((s) => Sets.sharedTermsKey(s))!;
    await Sets.selectSet(mixed.id);
    const before = calibrations().records;
    const report = await Sets.importCalibration(
      Cal.parseCalibration(
        JSON.stringify(
          Cal.toFile({
            model: Sets.composeModel(Sets.activeSet()),
            table: Cal.currentTable(),
            meta: {
              fittedAt: day(24),
              identity: Sets.setIdentity(),
              sharedTerms: Sets.sharedTermsKey(),
            },
          }),
        ),
      ),
    );
    expect(report.recorded).toBe(0);
    expect(calibrations().records).toEqual(before);
  });
});
