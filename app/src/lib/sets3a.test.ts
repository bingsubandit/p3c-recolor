// Plan step 3A.2: sets other than CMYKW. Colours of the SUNLU, eSUN and Matte Skin filaments are synthetic
// (stand-ins, not spool data); black, white and cyan are the built-in set's published values.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { renderCardPhoto } from '../../tests/helpers/cardPhoto';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { hexToLab } from './color';
import { moveRecipe } from './customMix';
import { planCard } from './calibration/card';
import { acceptedSet } from './calibration/cardCells';
import {
  cardQuality,
  cardReadings,
  measureCard,
} from './calibration/cardMeasure';
import { fitAndBake } from './calibration/fit';
import { runCalibration } from './calibration/runCalibration';
import {
  BUILTIN_SET,
  fallbackSlot,
  modelFromSet,
  opaqueDarkIndex,
  quickTable,
  type FilamentSet,
  type SetFilament,
} from './filaments';
import { oneStepSolve } from './onestep/solve';
import {
  assignmentFor,
  candidateRecipes,
  getTableEpoch,
  hasRecipe,
  optimizeColor,
  predictedLin,
  resetTable,
  setReservedSlots,
  setTable,
} from './optimizer';
import { getActiveFilamentSet, setActiveFilamentSet } from './printers';
import { resolveSeeThroughSlot } from './seeThrough';
import * as Sets from './sets';
import { isStale } from './staleRefresh';
import { exportP3C, planSlots } from './threemf/export';
import { load } from './threemf/load';
import type { Recipe } from './types';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from './userState/file';

const FIX = fileURLToPath(
  new URL('../../tests/fixtures/files/', import.meta.url),
);
const set = (id: string, fs: Omit<SetFilament, 'slot'>[]): FilamentSet => ({
  id,
  name: id,
  filaments: fs.map((f, i) => ({ ...f, slot: i + 1 })),
});
const [CYAN, , , BLACK, WHITE] = BUILTIN_SET.filaments;
const CLEARS = [
  { brand: 'SUNLU', name: 'Clear Blue', hex: '#2a6fd0', td: 6 },
  { brand: 'SUNLU', name: 'Clear Red', hex: '#d03a3a', td: 6 },
  { brand: 'SUNLU', name: 'Clear Orange', hex: '#f08a20', td: 6 },
];

const storage = installMemStorage();
const previous = getActiveFilamentSet();
afterEach(() => {
  setActiveFilamentSet(previous);
  setReservedSlots([]);
  resetTable();
});

const reference = (f: SetFilament) => ({ ...f, calibrationOnly: true });
/**
 * The set of plan step 3A and the see-through one, references last (stand-in colours for all but black, white and
 * cyan).
 */
const SETS = {
  seeThrough: set('see3a', [...CLEARS, reference(BLACK), reference(WHITE)]),
  main: set('main3a', [
    { brand: 'eSUN', name: 'Brown', hex: '#7a4a30', td: 3 },
    { brand: 'Overture', name: 'Matte Skin', hex: '#e8b898', td: 3 },
    { ...CYAN },
    reference(BLACK),
    reference(WHITE),
  ]),
};
const REFERENCES = [4, 5];
const TARGETS = ['#000000', '#ffffff', '#803020', '#2060c0', '#d0a080'];
const plain = (r: Recipe) => r.slots.every((s) => !REFERENCES.includes(s));

afterEach(async () => {
  storage.clear();
  await Sets.resetSetupForTests({ old: true });
});

describe.each(Object.entries(SETS))(
  'set %s: estimate, card, fit and export',
  (_name, chosen) => {
    it('never puts a calibration-only filament in a model recipe', async () => {
      await Sets.saveSet(chosen);
      const models = () => [
        ...candidateRecipes().map((c) => c.recipe),
        ...TARGETS.flatMap((t) =>
          optimizeColor(t).alternatives.map((a) => a.recipe),
        ),
        ...oneStepSolve(
          TARGETS.map((t) => ({ lab: hexToLab(t), w: 1 })),
          { N: null, lambda: 0, pinned: [] },
        ).recipes,
      ];
      // estimate
      await Sets.rebuildActiveTable({ photons: 20, workers: 0 });
      expect(models().filter((r) => !plain(r))).toEqual([]);

      // the card prints them: as reference strips and in its own mixes, all predictable from the table
      const plan = planCard();
      expect(plan.refs.black).toBeDefined();
      expect(plan.refs.white).toBeDefined();
      const cells = plan.nubs.slice(0, plan.cells);
      expect(
        cells.some((n) => n.recipe.slots.length > 1 && !plain(n.recipe)),
      ).toBe(true);
      for (const n of plan.nubs) predictedLin(n.recipe, 90);

      // calibrated, from a synthetic photo of that card
      const { png, corners } = renderCardPhoto(plan);
      const { width, height, data } = PNG.sync.read(png);
      const m = measureCard({ image: { width, height, data }, corners }, plan);
      expect(m.method).toBe('kw');
      const outcome = await runCalibration({
        plan,
        measured: m.nubs,
        accepted: acceptedSet(m.nubs, cardQuality(m, plan), false),
        cardPhotos: { photos: [m.nubs], dropped: [] },
        photons: 20,
        workers: 0,
        signal: new AbortController().signal,
      });
      expect(outcome).toBe('applied');
      for (const n of plan.nubs) predictedLin(n.recipe, 90);
      expect(models().filter((r) => !plain(r))).toEqual([]);

      // export: every mixed filament of the file is made of the other three
      const cube = await load(
        new Uint8Array(readFileSync(join(FIX, 'painted_cube.3mf'))),
      );
      const assignments = cube.usedExtruders.map((e, i) =>
        assignmentFor(e, optimizeColor(TARGETS[i]).best.recipe),
      );
      const file = await JSZip.loadAsync(
        await exportP3C(cube, assignments, { set: Sets.activeSet() }),
      );
      const settings = JSON.parse(
        await file.file('Metadata/project_settings.config')!.async('string'),
      );
      const mixed = planSlots(assignments, 5).mixed;
      expect(settings.filament_colour).toHaveLength(5 + mixed.length);
      expect(mixed.filter((a) => !plain(a.recipe))).toEqual([]);
    }, 240_000);
  },
);

describe('for calibration only', () => {
  const main = SETS.seeThrough;
  const usedSlots = () => [
    ...new Set(candidateRecipes().flatMap((c) => c.recipe.slots)),
  ];

  it('is saved with the set, undoable, and survives the setup and user state files', async () => {
    await Sets.saveSet(
      set('toggle', [...CLEARS, BLACK, WHITE] as SetFilament[]),
    );
    const before = Sets.getSetupState();
    expect(usedSlots().sort()).toEqual([1, 2, 3, 4, 5]);
    const epoch = getTableEpoch();
    await Sets.setCalibrationOnly(5, true);
    expect(getTableEpoch()).toBeGreaterThan(epoch);
    expect(usedSlots().sort()).toEqual([1, 2, 3, 4]);
    const setup = Sets.exportSetup();
    const userState = await exportUserStateText();
    await Sets.restoreSetupState(before);
    expect(usedSlots().sort()).toEqual([1, 2, 3, 4, 5]);
    expect(Sets.activeSet().filaments[4]).not.toHaveProperty('calibrationOnly');

    storage.clear();
    await Sets.resetSetupForTests({ old: true });
    await Sets.importSetup(setup);
    await Sets.selectSet('toggle');
    expect(usedSlots().sort()).toEqual([1, 2, 3, 4]);

    storage.clear();
    await Sets.resetSetupForTests({ old: true });
    await applyImport(await planImport(readUserStateFile(userState)), false);
    await Sets.selectSet('toggle');
    expect(Sets.activeSet().filaments[4].calibrationOnly).toBe(true);
    expect(usedSlots().sort()).toEqual([1, 2, 3, 4]);
  });

  it('follows the filament, not the slot number', async () => {
    const [b, r, o, k, w] = main.filaments;
    await Sets.saveSet(set('permuted', [w, b, k, r, o]));
    expect(usedSlots().sort()).toEqual([2, 4, 5]);
  });

  it('keeps it out of hand-set mixes, see-through parts, the unmapped stand-in and saved palettes', async () => {
    await Sets.saveSet(main);
    expect(
      moveRecipe({ slots: [1], ratios: [1] }, [1, 2, 3, 4, 5], 5, 50),
    ).toBeNull();
    expect(
      resolveSeeThroughSlot(
        { kind: 'clear', slot: 1 },
        [
          { ...main.filaments[0], transparency: { kind: 'clear' as const } },
        ].map((f) => ({ ...f, calibrationOnly: true })),
      ),
    ).toBeUndefined();
    expect(fallbackSlot(main, '#ffffff')).not.toBe(5);
    const locked = { slots: [5], ratios: [1] };
    expect(hasRecipe(locked)).toBe(true);
    expect(isStale({ recipes: { 1: locked } } as never)).toBe(true);
  });

  it('refuses to leave a set with nothing to mix', async () => {
    await Sets.saveSet(set('two', [BLACK, reference(WHITE)]));
    await expect(Sets.setCalibrationOnly(1, true)).rejects.toThrow(/mixes/);
  });
});

describe('references the set may lack', () => {
  const colours = [...CLEARS, { name: 'Green', hex: '#2e9e4f' }];
  it.each([
    ['black only', [...CLEARS, BLACK], true, false],
    ['white only', [...CLEARS, WHITE], false, true],
    ['neither, four filaments', colours, false, false],
    ['six filaments', [...colours, BLACK, WHITE], true, true],
  ])('%s: the card prints the strips the set has', async (_n, fs, k, w) => {
    await Sets.saveSet(set('refs', fs as SetFilament[]));
    const plan = planCard();
    expect([
      plan.refs.black !== undefined,
      plan.refs.white !== undefined,
    ]).toEqual([k, w]);
    for (const n of plan.nubs) predictedLin(n.recipe, 90);
  });
});

describe('a card whose own strips fail', () => {
  it('asks for a new photo and gives no reading, paper marked or not', async () => {
    const plan = planCard();
    const { png, corners } = renderCardPhoto(plan);
    const { width, height, data } = PNG.sync.read(png);
    const m = measureCard(
      {
        image: { width, height, data },
        corners,
        paper: { x: 30, y: 25 },
        missing: { black: true },
      },
      plan,
    );
    const issue = cardQuality(m, plan).find((i) => i.code === 'no-reference');
    expect(issue?.severity).toBe('block');
    expect(issue?.retake).toMatch(/^Retake/);
    expect(`${issue?.message} ${issue?.retake}`).not.toMatch(/paper/i);
    expect(cardReadings(m, plan)).toEqual([]);
  });
});

describe('a reading on one strip colour only', () => {
  it.each(['black', 'white'] as const)(
    'is not a reading when the %s strips fail and no paper is marked',
    (kind) => {
      const plan = planCard();
      const { png, corners } = renderCardPhoto(plan);
      const { width, height, data } = PNG.sync.read(png);
      const m = measureCard(
        {
          image: { width, height, data },
          corners,
          missing: { [kind]: true },
        },
        plan,
      );
      expect(m.method).toBe(kind === 'black' ? 'white' : 'black');
      expect(m.nubs.length).toBeGreaterThan(0);
      expect(cardReadings(m, plan)).toEqual([]);
    },
  );
});

describe('a fit keeps the recipes the set allows', () => {
  // Maia, Dec 24: every filament of a set may be mixed (this replaces "one material per recipe", Dec 5)
  it('mixes PLA with PETG, before and after a fit', async () => {
    const s = set('mat', [
      { name: 'Blue', hex: '#2a6fd0' },
      { name: 'Red', hex: '#d03a3a' },
      { name: 'Teal', hex: '#20a0a0', material: 'PETG' },
    ]);
    const before = quickTable(s);
    const model = modelFromSet(s, { kernel: 'v1', photons: 50, iters: 2 });
    const res = await fitAndBake(
      model,
      [{ slots: [0], ratios: [1], angle: 90, measuredLin: [0.1, 0.2, 0.5] }],
      before,
      {
        photons: 20,
        engine90: false,
        workers: 0,
        fit: { rounds: 1, photons: 20, finalPhotons: 20 },
      },
    );
    expect(res.table.recipes.map((r) => r.c.join()).sort()).toEqual(
      before.recipes.map((r) => r.c.join()).sort(),
    );
    expect(before.recipes.map((r) => r.c.join())).toContain('1,3');
  });
});

describe('black reference', () => {
  it('is never a saturated dark blue', () => {
    const fs = set('blue', [
      { brand: 'Bambu', name: 'Blue', hex: '#0a2580', td: 1 },
      { name: 'Red', hex: '#d03a3a' },
    ]).filaments;
    expect(opaqueDarkIndex(fs)).toBe(-1);
    expect(
      opaqueDarkIndex([...fs, { ...BLACK, slot: 3 }]),
      'a black beside it wins',
    ).toBe(2);
  });
});

describe('export of a colour the file cannot map', () => {
  const cube = () =>
    load(new Uint8Array(readFileSync(join(FIX, 'painted_cube.3mf'))));
  const coloursOfObjects = async (bytes: Uint8Array) =>
    [
      ...(await (
        await JSZip.loadAsync(bytes)
      )
        .file('Metadata/model_settings.config')!
        .async('string'))!.matchAll(/key="extruder" value="(\d+)"/g),
    ].map((m) => +m[1]);

  it('takes the filament nearest to its colour, not slot 1, in a set without white', async () => {
    const s = set('nowhite', CLEARS);
    setActiveFilamentSet(s);
    setTable(quickTable(s));
    const model = await cube();
    // no assignment at all: every state of the file is unmapped
    model.sourcePalette = model.sourcePalette.map(() => '#e04030');
    const used = await coloursOfObjects(await exportP3C(model, [], { set: s }));
    expect(used.length).toBeGreaterThan(0);
    expect(new Set(used)).toEqual(new Set([2]));
  });
});
