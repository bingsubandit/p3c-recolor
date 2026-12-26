// Baseline of the one-store migration (project/research/per-filament-calibration.md, section 3): for every stored
// state in tests/fixtures/calstore, each set's composed model and table in use. A change of the store must give the
// same bytes; the only listed exception is `mixed-terms`, once the shared terms are unified (step 6).
// `WRITE_BASELINE=1` rewrites recorded.json; do that only for a change that is meant to move these colours.
import '../../../tests/legacyFiles';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

// the background estimate of a set without a stored table never lands: the table in use is then the quick one
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from '../sets';
import * as Cal from '../calibration/store';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const ROOT = resolve(__dirname, '../../../..');
const DIR = resolve(ROOT, 'app/tests/fixtures/calstore');
const RECORDED = resolve(DIR, 'recorded.json');
const WRITE = !!process.env.WRITE_BASELINE;

/** a stored text, inline or the bytes of a committed file */
type Stored = string | { file: string };
interface Fixture {
  about: string;
  local: Record<string, Stored>;
  idb: Record<string, Stored>;
}
const text = (s: Stored) =>
  typeof s === 'string' ? s : readFileSync(resolve(ROOT, s.file), 'utf8');
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');

const names = readdirSync(DIR)
  .filter((f) => f.endsWith('.json') && f !== 'recorded.json')
  .map((f) => f.slice(0, -'.json'.length))
  .sort();
const recorded = (
  WRITE ? {} : JSON.parse(readFileSync(RECORDED, 'utf8'))
) as Record<string, unknown>;
const written: Record<string, unknown> = {};

afterAll(() => {
  removeFakeIdb();
  if (WRITE) writeFileSync(RECORDED, `${JSON.stringify(written, null, 2)}\n`);
});

async function load(name: string): Promise<void> {
  const f = JSON.parse(
    readFileSync(resolve(DIR, `${name}.json`), 'utf8'),
  ) as Fixture;
  await Sets.resetSetupForTests();
  mem.clear();
  const kv = stores.get('kv');
  kv?.clear();
  for (const [k, v] of Object.entries(f.local)) mem.set(k, text(v));
  for (const [k, v] of Object.entries(f.idb)) {
    if (!stores.has('kv')) stores.set('kv', new Map());
    stores.get('kv')!.set(k, text(v));
  }
  await Sets.restoreSetup();
}

describe('stored states give the recorded colours', () => {
  it('has every case of the design', () => {
    expect(names).toEqual([
      'idb-slot',
      'mixed-terms',
      'old-slot-only',
      'one-set',
      'owner-file',
      'partial',
      'swapped-order',
      'two-sets',
      'v2',
    ]);
  });

  it.each(names)(
    '%s',
    async (name) => {
      await load(name);
      const active = Sets.activeSet().id;
      const sets: Record<string, unknown> = {};
      // the active set first, as a reload shows it
      const ids = [
        active,
        ...Sets.allSets()
          .map((s) => s.id)
          .filter((id) => id !== active),
      ];
      for (const id of ids) {
        await Sets.selectSet(id);
        const s = Sets.activeSet();
        sets[id] = {
          calibrated: Sets.calibrationStatus(s).map((x) => x.calibrated),
          composed: Sets.composeModelFor(s),
          current: sha(Cal.currentModel()),
          currentV2: sha(Cal.currentModelV2()),
          stored: Cal.hasCalibrationFile(),
          table: sha(Cal.currentTable()),
        };
      }
      const got = JSON.parse(JSON.stringify({ active, sets }));
      if (WRITE) written[name] = got;
      else expect(got).toEqual(recorded[name]);
    },
    120_000,
  );
});
