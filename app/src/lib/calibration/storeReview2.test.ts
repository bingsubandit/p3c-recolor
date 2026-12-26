// Cases a second review of the one store found. Each states what a user should get.
import '../../../tests/legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

// no table is baked here: only which fits and tables are used
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from '../sets';
import { lostCalibrationText } from '../lostCalibrationText';
import * as Cal from './store';
import { modelFromSet, setRoles } from '../filaments';
import { KEYS, lsMem, storageNotice } from '../state/storage';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from '../userState/file';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import * as Clear from '../userState/clear';
import { lookupFit, recordNew } from './records';
import { calibrations, changeCalibrations } from './recordStore';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const P = 'bambu-p3c';
const DIR = resolve(__dirname, '../../../tests/fixtures/calstore');
const key = (n: string) => `||${n.toLowerCase()}|pla`;
const day = (d: number) =>
  `2026-12-${String(d).padStart(2, '0')}T12:00:00.000Z`;
const alb = (x: number): [number, number, number] => [x, x, x];
const json = (k: string) => JSON.parse(mem.get(k) ?? 'null');

async function install(name = 'one-set'): Promise<void> {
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
}
async function start(): Promise<void> {
  await Sets.restoreSetup();
  await Sets.selectSet('one');
}
async function restart(): Promise<void> {
  await Sets.resetSetupForTests();
  await Sets.restoreSetup();
}

const table = () => ({
  ...structuredClone(Cal.currentTable()),
  uncalibrated: false,
  roles: setRoles(Sets.activeSet()),
});
/** what a calibration run does after its fit */
async function calibrate(tag: number, at: string, mut = 1): Promise<void> {
  const m = Cal.currentModel();
  m.filaments = m.filaments.map((_, i) => ({
    mut: alb(mut),
    alb: alb(tag + i / 100),
  }));
  await Sets.recordFit(m, undefined, undefined, undefined, { fittedAt: at });
  await Cal.applyCalibration({
    model: m,
    table: table(),
    meta: { identity: Sets.setIdentity(), printer: P, fittedAt: at },
  });
  await Sets.keepActiveTable();
}
const shown = (n: string) =>
  lookupFit(calibrations(), key(n), P).optics?.alb[0];
/** refuse every write of the store until called again */
function refuse(): () => void {
  const s = globalThis.localStorage;
  const set = s.setItem.bind(s);
  s.setItem = (k: string, v: string) => {
    if (k === KEYS.calibrations) throw new Error('full');
    set(k, v);
  };
  return () => {
    s.setItem = set;
  };
}
const rename = (from: string, to: string) =>
  Sets.editActiveSet((fs) =>
    fs.map((f) => (f.name === from ? { ...f, name: to } : f)),
  );

beforeEach(() => install());

// first: a refused write marks the page as not saving from then on
it('sets a damaged store text aside and saves what follows (1)', async () => {
  const damaged = '{"version":1,"rec';
  mem.set(KEYS.calibrations, damaged);
  await start();
  await calibrate(0.3, day(20));
  await restart();
  expect(shown('Cyan')).toBe(0.3);
  const copy = [...mem].find(([k]) => k.startsWith(`${KEYS.calibrations}.`));
  expect(copy?.[1]).toBe(damaged);
  expect(storageNotice()).toBe('set-aside');
});

it('says so when the store cannot be saved at the start, and saves it at the next change with room (1)', async () => {
  const free = refuse();
  await start();
  expect(storageNotice()).toBe('all');
  await calibrate(0.3, day(20));
  free();
  await calibrate(0.4, day(21));
  await restart();
  expect(shown('Cyan')).toBe(0.4);
});

it('leaves the store of a newer version as it is (1)', async () => {
  const newer = '{"version":2}';
  mem.set(KEYS.calibrations, newer);
  await start();
  await calibrate(0.3, day(20));
  expect(mem.get(KEYS.calibrations)).toBe(newer);
  expect(shown('Cyan')).toBe(0.3);
  expect(storageNotice()).toBe('all');
});

it('adds what was refused to what another tab has stored since (7)', async () => {
  await start();
  const free = refuse();
  await calibrate(0.3, day(20));
  free();
  mem.set(
    KEYS.calibrations,
    JSON.stringify(
      recordNew(
        json(KEYS.calibrations),
        {
          fittedAt: day(21),
          printerModel: P,
          family: 'v1',
          source: 'calibration',
        },
        [{ key: key('White'), mut: alb(1), alb: alb(0.77) }],
      ),
    ),
  );
  await Sets.syncFromOtherTab(KEYS.calibrations, mem.get(KEYS.calibrations)!);
  expect([shown('Cyan'), shown('White')]).toEqual([0.3, 0.77]);
  await calibrate(0.4, day(22));
  const stored = json(KEYS.calibrations).records.flatMap(
    (r: { filaments: { alb: number[] }[] }) => r.filaments.map((f) => f.alb[0]),
  );
  expect(stored).toEqual(expect.arrayContaining([0.3, 0.77, 0.4]));
});

it('reads what another tab wrote after a refused write, not the text held here (7)', () => {
  const s = globalThis.localStorage;
  const set = s.setItem.bind(s);
  mem.set('k', 'old');
  s.setItem = () => {
    throw new Error('full');
  };
  lsMem()!.setItem('k', 'mine');
  s.setItem = set;
  expect(lsMem()!.getItem('k')).toBe('mine');
  mem.set('k', 'theirs');
  expect(lsMem()!.getItem('k')).toBe('theirs');
});

/** a calibration of another date, set aside until the user says so */
function setAside(tag: number, at: string): void {
  changeCalibrations((s) => {
    const next = recordNew(
      s,
      { fittedAt: at, printerModel: P, family: 'v1', source: 'calibration' },
      [{ key: key('Cyan'), mut: alb(1), alb: alb(tag) }],
    );
    const id = next.records[0].id;
    return {
      ...s,
      records: next.records,
      retired: [...s.retired, { record: id, key: key('Cyan'), at, held: true }],
    };
  });
}

it('"Use" takes a set-aside calibration that is newer, and keeps the newer one over an older (2)', async () => {
  await start();
  await calibrate(0.3, day(10));
  setAside(0.1, day(5));
  expect(await Sets.attachQuarantinedFits()).toEqual({
    attached: 0,
    kept: ['Cyan'],
  });
  setAside(0.7, day(15));
  expect((await Sets.attachQuarantinedFits()).attached).toBe(1);
  expect(shown('Cyan')).toBe(0.7);
});

it('does not offer what is only the estimate of the filament (2)', async () => {
  await start();
  await Sets.resetActiveCalibration();
  const file = JSON.parse(await exportUserStateText());
  const set = Sets.activeSet();
  const bare = {
    ...set,
    filaments: set.filaments.map(({ optics: _o, ...f }) => f),
  };
  const estimate = modelFromSet(bare).filaments;
  file.calibrations = [
    {
      id: 'old-partial',
      fittedAt: day(20),
      printerModel: P,
      family: 'v1',
      source: 'calibration',
      setId: 'one',
      summary: { partial: true },
      filaments: [
        { key: key('Cyan'), mut: alb(1), alb: alb(0.3) },
        { key: key('Magenta'), ...estimate[1] },
      ],
    },
  ];
  file.retired = [];
  delete file.tables;
  await install();
  await start();
  await Sets.resetActiveCalibration();
  const read = readUserStateFile(JSON.stringify(file));
  await applyImport(await planImport(read), true);
  expect(Sets.quarantinedFitCount()).toBe(1);
  await Sets.attachQuarantinedFits();
  expect(shown('Cyan')).toBe(0.3);
  expect(shown('Magenta')).toBeUndefined();
});

const nearBlackYellow = () =>
  Sets.editActiveSet((fs) =>
    fs.map((f) => (f.name === 'Yellow' ? { ...f, hex: '#101010' } : f)),
  );

it('bakes anew where a hex change gives the set other roles (3)', async () => {
  await start();
  await calibrate(0.02, day(20), 40); // measured opaque
  await nearBlackYellow();
  expect(setRoles(Sets.activeSet()).dark).toEqual([3]);
  expect(Cal.currentTable().roles).toEqual(setRoles(Sets.activeSet()));
});

it('keeps the table where the near-black hex is measured see-through, as a bake would (3)', async () => {
  await start();
  await calibrate(0.3, day(20));
  await nearBlackYellow();
  expect(Cal.currentTable().roles?.dark).toEqual([]);
  expect(Sets.tableHoldsFits()).toBe(true);
});

it('keeps the colours of a converted file that brought no calibration (4)', async () => {
  await start();
  const f = Cal.toFile(Cal.currentCalibration()!);
  await Sets.resetActiveCalibration();
  f.meta = { ...f.meta, sharedTerms: 'k', estimateKey: 'e' };
  const report = await Sets.importCalibration(
    Cal.parseCalibration(JSON.stringify(f)),
  );
  expect([report.recorded, report.tableApplied]).toEqual([0, true]);
  const before = Cal.currentCalibration()!.model;
  await restart();
  expect(Cal.currentCalibration()?.model).toEqual(before);
});

it('shows no table of the old name after a rename, tells so, and restores on renaming back (5)', async () => {
  await start();
  await calibrate(0.3, day(20));
  await rename('Cyan', 'Sky');
  expect(Sets.calibrationStatus().map((s) => s.calibrated)).toEqual([
    false,
    true,
    true,
  ]);
  expect(Cal.currentCalibration()?.model.filaments[0].alb[0]).not.toBe(0.3);
  expect(lostCalibrationText(Sets.getLostCalibration()!)).toBe(
    'Sky is not calibrated. Rename it back to Cyan to restore it.',
  );
  await restart();
  expect(Cal.currentCalibration()?.model.filaments[0].alb[0]).not.toBe(0.3);
  await rename('Sky', 'Cyan');
  expect(Cal.currentCalibration()?.model.filaments[0].alb[0]).toBe(0.3);
});

it('starts with a damaged list of sets, and keeps the text aside (6)', async () => {
  const setup = json(KEYS.setup);
  setup.sets = {};
  const damaged = JSON.stringify(setup);
  mem.set(KEYS.setup, damaged);
  await expect(Sets.restoreSetup()).resolves.toBeUndefined();
  const copy = [...mem].find(([k]) => k.startsWith(`${KEYS.setup}.damaged`));
  expect(copy?.[1]).toBe(damaged);
});

it('shows no table with estimates when a partial file is loaded over a full calibration (8)', async () => {
  await start();
  await calibrate(0.3, day(20));
  const file = Cal.toFile(Cal.currentCalibration()!);
  file.meta = {
    ...file.meta,
    fittedAt: day(21),
    partial: true,
    calibratedKeys: [key('Cyan')],
  };
  file.model.albedo = [alb(0.6), alb(0.9), alb(0.9)];
  await Sets.importCalibration(Cal.parseCalibration(JSON.stringify(file)));
  const now = Cal.currentCalibration();
  expect(now?.model.filaments[1].alb[0]).not.toBe(0.9);
  expect(shown('Magenta')).toBe(0.31);
});

it('clears the copies of damaged texts too, and puts them back with the rest', async () => {
  mem.set(KEYS.calibrations, '{bad');
  await start();
  const copies = () =>
    [...mem].filter(([k]) => k.includes('.damaged.')).map(([, v]) => v);
  expect(copies()).toEqual(['{bad']);
  vi.stubGlobal('navigator', { locks: fakeLocks() });
  expect(await Clear.clearSetup()).toBe(true);
  expect(copies()).toEqual([]);
  await Clear.restoreCleared();
  expect(copies()).toEqual(['{bad']);
  vi.unstubAllGlobals();
});

it('tells the same when an edit of brand or material drops a calibration', async () => {
  await start();
  await calibrate(0.3, day(20));
  const edit = (patch: { brand?: string; material?: string }) =>
    Sets.editActiveSet((fs) =>
      fs.map((f) => (f.name === 'Cyan' ? { ...f, ...patch } : f)),
    );
  const said = () => lostCalibrationText(Sets.getLostCalibration()!);
  const was = Sets.activeSet().filaments[0];
  await edit({ material: 'PETG' });
  expect(said()).toBe(
    `Cyan is not calibrated. Set the material back to ${was.material ?? 'PLA'} to restore it.`,
  );
  await edit({ material: was.material });
  await edit({ brand: 'Other' });
  expect(said()).toBe(
    `Cyan is not calibrated. ${was.brand ? `Set the brand back to ${was.brand}` : 'Remove the brand'} to restore it.`,
  );
});
