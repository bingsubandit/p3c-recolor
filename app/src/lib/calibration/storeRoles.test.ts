// A black whose measured opacity differs from what its TD says: the table of its fit is baked once and then stays.
// Real bakes, at few photons.
import '../../../tests/legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

const bakes = vi.hoisted(() => ({ n: 0 }));
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return {
    ...m,
    buildSetTable: (...a: Parameters<typeof m.buildSetTable>) => {
      bakes.n++;
      return m.buildSetTable(...a);
    },
  };
});

import * as Sets from '../sets';
import * as Cal from './store';
import { KEYS } from '../state/storage';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const DIR = resolve(__dirname, '../../../tests/fixtures/calstore');

const seeThrough = { mut: [0.8, 0.8, 0.8], alb: [0.5, 0.5, 0.5] };
const opaque = { mut: [40, 40, 40], alb: [0.02, 0.02, 0.02] };
const white = { mut: [9, 9, 9], alb: [0.98, 0.98, 0.98] };

async function install(td?: number): Promise<void> {
  const f = JSON.parse(readFileSync(resolve(DIR, 'one-set.json'), 'utf8')) as {
    local: Record<string, string>;
    idb: Record<string, string>;
  };
  await Sets.resetSetupForTests();
  mem.clear();
  stores.get('kv')?.clear();
  for (const [k, v] of Object.entries(f.local))
    if (k !== KEYS.library && !k.startsWith(KEYS.calibration)) mem.set(k, v);
  const setup = JSON.parse(mem.get(KEYS.setup)!);
  const black = {
    slot: 1,
    name: 'Black',
    hex: '#1a1a1a',
    ...(td ? { td } : {}),
  };
  const other = { slot: 2, name: 'White', hex: '#f4f4f4' };
  setup.sets = [
    { id: 'one', name: 'One', filaments: [black, other] },
    {
      id: 'rev',
      name: 'Rev',
      filaments: [
        { ...other, slot: 1 },
        { ...black, slot: 2 },
      ],
    },
  ];
  setup.setId = 'one';
  mem.set(KEYS.setup, JSON.stringify(setup));
}
const dropCache = () => {
  for (const k of [...(stores.get('kv')?.keys() ?? [])])
    if (k.startsWith(KEYS.cachePrefix)) stores.get('kv')!.delete(k);
};

for (const [name, black, td] of [
  ['a see-through black without a TD', seeThrough, undefined],
  ['an opaque black with a high TD', opaque, 12],
  ['an opaque black without a TD', opaque, undefined],
] as const)
  for (const both of [true, false])
    it(`${name}, ${both ? 'both calibrated, shown in another set' : 'only the black calibrated'}`, async () => {
      await install(td);
      await Sets.restoreSetup();
      Sets.configureEstimate({
        auto: false,
        options: { photons: 40, workers: 1 },
      });
      const model = Cal.currentModel();
      model.filaments[0] = structuredClone(black) as never;
      if (both) model.filaments[1] = white as never;
      await Sets.recordFit(
        model,
        both ? undefined : [0],
        undefined,
        undefined,
        {
          fittedAt: '2026-12-20T00:00:00.000Z',
        },
      );
      if (both) await Sets.selectSet('rev');
      await Sets.finishEstimate();
      const told = Sets.getColoursChanged();
      const roles = Cal.currentTable().roles;
      for (let start = 0; start < 2; start++) {
        dropCache();
        await Sets.resetSetupForTests();
        await Sets.restoreSetup();
        bakes.n = 0;
        await Sets.finishEstimate();
        expect(bakes.n).toBe(0);
        expect(Sets.shownStatus().map((x) => x.calibrated)).toEqual([
          true,
          both,
        ]);
        expect(Sets.tableHoldsFits()).toBe(true);
        expect(Cal.currentTable().roles).toEqual(roles);
        expect(Sets.getColoursChanged()).toBeLessThanOrEqual(told);
      }
    }, 120_000);
