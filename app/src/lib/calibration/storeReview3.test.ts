// Loading a setup file of an earlier version, whose partial calibrations list estimated filaments as calibrated.
import '../../../tests/legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// no table is baked here: only which fits are used
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});
/** the workers started, when the test gives the page a Worker */
const workers = vi.hoisted(
  () =>
    [] as {
      job: unknown;
      dead: boolean;
      onmessage: (e: { data: unknown }) => void;
    }[],
);
vi.mock('../userState/estimate.worker?worker&inline', () => ({
  default: class {
    job: unknown;
    dead = false;
    onmessage = (_e: { data: unknown }) => undefined as void;
    postMessage(job: unknown) {
      this.job = job;
      workers.push(this);
    }
    terminate() {
      this.dead = true;
    }
  },
}));

import { forgetSet } from '../../../tests/helpers/filamentCalibrations';
import * as Sets from '../sets';
import * as Cal from './store';
import { modelFromSet } from '../filaments';
import { KEYS } from '../state/storage';
import {
  getEstimateProgress,
  modelsFor,
  type EstimateJob,
} from '../userState/estimates';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from '../userState/file';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import { lookupFit } from './records';
import { calibrations } from './recordStore';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const P = 'bambu-p3c';
const DIR = resolve(__dirname, '../../../tests/fixtures/calstore');
const key = (n: string) => `||${n.toLowerCase()}|pla`;
const day = (d: number) =>
  `2026-12-${String(d).padStart(2, '0')}T12:00:00.000Z`;
const alb = (x: number): [number, number, number] => [x, x, x];

async function install(): Promise<void> {
  const f = JSON.parse(readFileSync(resolve(DIR, 'one-set.json'), 'utf8')) as {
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
  await Sets.selectSet('one');
  await forgetSet();
}

/** An old partial calibration of the set: the filaments of `measured` were, the others of `listed` are estimates. */
async function oldFile(
  at: string,
  measured: readonly string[],
  listed: readonly string[],
): Promise<string> {
  const file = JSON.parse(await exportUserStateText());
  const set = Sets.activeSet();
  const estimate = modelFromSet({
    ...set,
    filaments: set.filaments.map(({ optics: _o, ...f }) => f),
  }).filaments;
  file.calibrations = [
    {
      id: `old-${at}`,
      fittedAt: at,
      printerModel: P,
      family: 'v1',
      source: 'calibration',
      setId: 'one',
      summary: { partial: true },
      filaments: listed.map((n) => {
        const i = set.filaments.findIndex((f) => f.name === n);
        return measured.includes(n)
          ? { key: key(n), mut: alb(1), alb: alb(0.3) }
          : { key: key(n), ...estimate[i] };
      }),
    },
  ];
  file.retired = [];
  delete file.tables;
  return JSON.stringify(file);
}
const load = async (text: string, replace = false) => {
  const plan = await planImport(readUserStateFile(text));
  await applyImport(plan, replace);
  return plan;
};
const inUse = () =>
  ['Cyan', 'Magenta', 'Yellow'].map((n) => {
    const f = lookupFit(calibrations(), key(n), P);
    return f.state === 'calibrated' ? f.optics!.alb[0] : f.state;
  });
const calibrate = async (i: number, tag: number, at: string) => {
  const m = Cal.currentModel();
  m.filaments[i] = { mut: alb(1), alb: alb(tag) };
  await Sets.recordFit(m, [i], undefined, undefined, { fittedAt: at });
};

beforeEach(() => install());
afterEach(() => {
  workers.length = 0;
  vi.unstubAllGlobals();
});

it('the same file twice puts no estimate in use', async () => {
  const file = await oldFile(day(20), ['Cyan'], ['Cyan', 'Magenta', 'Yellow']);
  await load(file);
  const once = inUse();
  expect(once).toEqual(['estimate', 'estimate', 'estimate']);
  await load(file);
  await load(file, true);
  expect(inUse()).toEqual(once);
});

it('two old backups and a calibration of Cyan between them: it stays, with no conflict', async () => {
  const first = await oldFile(day(20), [], ['Cyan', 'Magenta']);
  const second = await oldFile(day(24), [], ['Cyan', 'Magenta', 'Yellow']);
  await load(first);
  await calibrate(0, 0.77, day(22));
  const plan = await load(second, true);
  expect(plan.conflicts.filter((c) => c.kind === 'calibration')).toEqual([]);
  await load(first, true);
  expect(inUse()).toEqual([0.77, 'estimate', 'estimate']);
});

it('a filament the user forgot before loading gets no estimate', async () => {
  const file = await oldFile(day(20), [], ['Cyan', 'Magenta']);
  await calibrate(1, 0.5, day(10));
  await forgetSet();
  await load(file);
  await load(file, true);
  expect(inUse()).toEqual(['estimate', 'estimate', 'estimate']);
});

/** Start a load whose check waits for the test. */
async function begin(text: string, replace: boolean) {
  vi.stubGlobal('Worker', class {});
  const plan = await planImport(readUserStateFile(text));
  const done = applyImport(plan, replace);
  done.catch(() => {});
  await vi.waitFor(() => expect(workers).toHaveLength(1));
  return { done, worker: workers[0] };
}
const stored = () =>
  JSON.stringify([[...mem].sort(), [...(stores.get('kv') ?? [])].sort()]);

it('a failed check ends the load with its message, and nothing is written', async () => {
  const file = await oldFile(day(20), [], ['Cyan', 'Magenta']);
  const before = stored();
  const { done, worker } = await begin(file, false);
  worker.onmessage({ data: { frac: 0.5 } });
  expect(getEstimateProgress()).toBe(0.5);
  worker.onmessage({ data: { error: 'boom' } });
  await expect(done).rejects.toThrow('boom');
  expect([getEstimateProgress(), worker.dead]).toEqual([null, true]);
  expect(stored()).toBe(before);
});

it('the worker posts a rejection back to the page', async () => {
  const posted: unknown[] = [];
  const self = {
    onmessage: null as null | ((e: { data: unknown }) => Promise<void>),
    postMessage: (m: unknown) => posted.push(m),
  };
  vi.stubGlobal('self', self);
  await import('../userState/estimate.worker');
  await self.onmessage!({ data: [{ set: null }] });
  expect(posted).toEqual([{ error: expect.any(String) }]);
});

for (const replace of [false, true])
  it(`a set edited while the file is checked keeps the edit (replace ${replace})`, async () => {
    const file = await oldFile(day(20), [], ['Cyan', 'Magenta']);
    const { done, worker } = await begin(file, replace);
    await Sets.editActiveSet((fs) =>
      fs.map((f) => (f.name === 'Yellow' ? { ...f, name: 'Lemon' } : f)),
    );
    worker.onmessage({
      data: {
        models: await modelsFor(worker.job as EstimateJob[], () => {}),
      },
    });
    expect(await done).toContain('1 item differing from the file kept.');
    expect(Sets.activeSet().filaments.map((f) => f.name)).toContain('Lemon');
    expect(mem.get(KEYS.setup)).toContain('Lemon');
  });
