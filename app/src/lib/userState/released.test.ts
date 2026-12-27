// Every format a release wrote stays readable (tests/fixtures/released/<date>-<format>/, never edited:
// tools/check_frozen.py). Each folder holds the file or the stored texts and expect.json: what a build must still
// find in it. Colours are compared while the light model is the one they were recorded with. A new format is a new
// folder; `WRITE_RELEASED=1` writes the expect.json of a folder that has none.
import '../../../tests/legacyFiles';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

// the background estimate of a set without a stored table never lands: the table in use is then the quick one
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Cal from '../calibration/store';
import { buildCardMesh, type CardPlan } from '../calibration/card';
import {
  importCardPlan,
  importSwatchPlan,
  printedCards,
  printedSwatches,
} from '../calibration/cardPlanStore';
import { STAGES } from '../calibration/stages';
import { swatchReadings } from '../calibration/swatchPhotos';
import { readingsOfText, readingsText } from '../calibration/readings';
import * as Corr from '../corrections';
import { predictedLin } from '../optimizer';
import * as Sets from '../sets';
import { parseSession } from '../state/session';
import { KEYS } from '../state/storage';
import { applyImport, planImport, readUserStateFile } from './file';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const DIR = resolve(__dirname, '../../../tests/fixtures/released');
const ROOT = resolve(__dirname, '../../../..');
const WRITE = !!process.env.WRITE_RELEASED;
afterAll(removeFakeIdb);

const read = (p: string) => readFileSync(resolve(DIR, p), 'utf8');
const sha = (x: string | Uint8Array) =>
  createHash('sha256').update(x).digest('hex').slice(0, 16);
const round = (x: unknown): unknown =>
  JSON.parse(
    JSON.stringify(x, (_k, v: unknown) =>
      typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v,
    ),
  );

/** Recipes every set of 2 or more filaments can draw. */
const RECIPES = [
  { slots: [1], ratios: [1] },
  { slots: [2], ratios: [1] },
  { slots: [1, 2], ratios: [0.5, 0.5] },
];

/** Compares with expect.json, or writes it for a new folder. `colours` only under the recorded light model. */
function check(
  folder: string,
  got: object,
  colours: object,
  same: 'all' | 'subset' = 'all',
): void {
  const file = resolve(DIR, folder, 'expect.json');
  const mine = round({ model: STAGES.model, loaded: got, colours }) as {
    model: number;
    loaded: object;
    colours: object;
  };
  if (WRITE && !existsSync(file))
    writeFileSync(file, `${JSON.stringify(mine, null, 2)}\n`);
  const want = JSON.parse(readFileSync(file, 'utf8')) as typeof mine;
  if (same === 'all') expect(mine.loaded).toEqual(want.loaded);
  else expect(mine.loaded).toMatchObject(want.loaded);
  if (want.model === STAGES.model) expect(mine.colours).toEqual(want.colours);
}

interface Stored {
  local: Record<string, string | { file: string }>;
  idb: Record<string, unknown>;
}
/** Picture records hold bytes: `{ $type, $bytes }` in the fixture. */
const bytes = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(bytes);
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  if (typeof o.$bytes === 'string') {
    const u8 = Uint8Array.from(Buffer.from(o.$bytes, 'base64'));
    return o.$type === 'ArrayBuffer' ? u8.buffer : u8;
  }
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, bytes(x)]));
};

async function empty(): Promise<void> {
  await Sets.resetSetupForTests();
  mem.clear();
  stores.get('kv')?.clear();
  Corr.loadPersisted();
}

async function browser(s: Stored): Promise<void> {
  await empty();
  const text = (v: string | { file: string }) =>
    typeof v === 'string' ? v : readFileSync(resolve(ROOT, v.file), 'utf8');
  for (const [k, v] of Object.entries(s.local)) mem.set(k, text(v));
  if (!stores.has('kv')) stores.set('kv', new Map());
  for (const [k, v] of Object.entries(s.idb))
    stores.get('kv')!.set(k, bytes(v));
  await Sets.restoreSetup();
  Corr.loadPersisted();
}

/** What the app holds: every set with its filaments and calibration, the corrections, cards, readings, pictures. */
async function held() {
  const active = Sets.activeSet().id;
  const sets: Record<string, object> = {};
  const colours: Record<string, object> = {};
  for (const id of [
    active,
    ...Sets.allSets()
      .map((s) => s.id)
      .filter((i) => i !== active),
  ]) {
    await Sets.selectSet(id);
    const s = Sets.activeSet();
    sets[id] = {
      filaments: s.filaments.map((f) => `${f.name} ${f.hex}`),
      calibrated: Sets.calibrationStatus(s).map((x) => x.calibrated),
      file: Cal.hasCalibrationFile(),
    };
    colours[id] = {
      recipes: RECIPES.map((r) => predictedLin(r, 90)),
      corrections: Corr.count(),
    };
  }
  await Sets.selectSet(active);
  const kv = [...(stores.get('kv')?.keys() ?? [])] as string[];
  const blocks = readingsOfText((await readingsText()) ?? undefined);
  return {
    loaded: {
      active,
      sets,
      printedCards: printedCards().map((c) => c.planId),
      printedSwatches: printedSwatches().map((x) => x.id),
      readings: blocks.map((b) => ({
        id: b.id,
        readings: b.readings.length,
        plan: b.plan?.planId,
        shots: b.shots?.length ?? 0,
      })),
      pictures: kv.filter((k) => k.startsWith(KEYS.photoPrefix)).length,
    },
    colours,
  };
}

const sizesOf = (p: CardPlan) => ({
  planId: p.planId,
  design: p.design,
  size: [p.width, p.height, p.footWidth, p.footDepth],
  cells: p.cells,
  mesh: sha(new Uint8Array(buildCardMesh(p, [128, 128], true).verts.buffer)),
});

const LOADERS: Record<string, (folder: string) => Promise<void>> = {
  async browser(folder) {
    await browser(JSON.parse(read(`${folder}/browser.json`)) as Stored);
    const h = await held();
    check(folder, h.loaded, h.colours);
  },
  async setup(folder) {
    await empty();
    await Sets.restoreSetup();
    const state = readUserStateFile(read(`${folder}/setup.json`));
    await applyImport(await planImport(state), true);
    const h = await held();
    check(folder, h.loaded, h.colours);
  },
  async 'swatch-photos'(folder) {
    await LOADERS.setup(folder);
    const file = JSON.parse(read(`${folder}/setup.json`)) as {
      swatchReadings: unknown[];
      pictures: unknown[];
    };
    expect(await swatchReadings()).toEqual(file.swatchReadings);
    const keys = [...(stores.get('kv')?.keys() ?? [])] as string[];
    expect(keys.filter((k) => k.startsWith(KEYS.photoPrefix))).toHaveLength(
      file.pictures.length,
    );
  },
  async stores(folder) {
    const got: Record<string, object> = {};
    const colours: Record<string, object> = {};
    for (const f of readdirSync(resolve(DIR, folder)).sort()) {
      if (f === 'expect.json') continue;
      await browser(JSON.parse(read(`${folder}/${f}`)) as Stored);
      const h = await held();
      got[f] = h.loaded;
      colours[f] = h.colours;
    }
    check(folder, got, colours);
  },
  'calibration-v1': calibrationFile,
  'calibration-v2': calibrationFile,
  async sessions(folder) {
    const got: Record<string, object> = {};
    for (const f of readdirSync(resolve(DIR, folder)).sort())
      if (f !== 'expect.json')
        got[f] = parseSession(JSON.parse(read(`${folder}/${f}`))).project!;
    // a later build may add fields to a session; none it had may go or change
    check(folder, got, {}, 'subset');
  },
  async card(folder) {
    const got: Record<string, object> = {};
    await empty();
    await Sets.restoreSetup();
    for (const f of readdirSync(resolve(DIR, folder)).sort()) {
      if (f === 'expect.json') continue;
      const data = f.endsWith('.3mf')
        ? new Uint8Array(readFileSync(resolve(DIR, folder, f)))
        : read(`${folder}/${f}`);
      got[f] = sizesOf(await importCardPlan(f, data));
    }
    check(folder, got, {});
  },
  async swatch(folder) {
    const got: Record<string, object> = {};
    await empty();
    await Sets.restoreSetup();
    for (const f of readdirSync(resolve(DIR, folder)).sort()) {
      if (f === 'expect.json') continue;
      const data = f.endsWith('.3mf')
        ? new Uint8Array(readFileSync(resolve(DIR, folder, f)))
        : read(`${folder}/${f}`);
      const id = await importSwatchPlan(f, data);
      const plan = printedSwatches().find((r) => r.id === id)!.plan;
      got[f] = {
        id,
        cards: plan.cards.map((c) => sizesOf(c.plan)),
        entries: plan.entries.length,
      };
    }
    check(folder, got, {});
  },
};

/** A calibration file is read without loss: writing it again gives the same content. */
async function calibrationFile(folder: string): Promise<void> {
  await empty();
  await Sets.restoreSetup();
  const text = read(`${folder}/calibration.json`);
  const c = Cal.parseCalibration(text);
  expect(JSON.parse(JSON.stringify(Cal.toFile(c)))).toEqual(JSON.parse(text));
  check(
    folder,
    { fittedAt: c.meta.fittedAt, filaments: c.model.filaments.length },
    { recipes: c.table.recipes.length, table: sha(JSON.stringify(c.table)) },
  );
}

const folders = readdirSync(DIR).sort();

describe('files and saved states of released builds still load', () => {
  it('has a folder for every format', () => {
    const formats = new Set(folders.map((f) => f.slice('YYYY-MM-DD-'.length)));
    expect([...formats].sort()).toEqual(Object.keys(LOADERS).sort());
  });

  it.each(folders)(
    '%s',
    async (folder) => {
      await LOADERS[folder.slice('YYYY-MM-DD-'.length)](folder);
    },
    120_000,
  );
});
