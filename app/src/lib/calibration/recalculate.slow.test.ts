// Recalculation after an update (recalculate.ts), on synthetic cards whose colours are known: the sets, stores,
// pictures, fit and bake are real (node, no workers, few photons).
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { renderScene } from '../../../tests/helpers/cardScene';
import { linToHex, type RGB } from '../color';
import * as Sets from '../sets';
import { fitAll } from '../lightmodel/calibrate';
import { predict } from '../lightmodel/model';
import { buildObservations } from './observations';
import { KEYS } from '../state/storage';
import { acceptedSet } from './cardCells';
import { planCard } from './card';
import { measureCard, type Corners } from './cardMeasure';
import { calibrationInputs } from './inputs';
import { combineMeasurements } from './combine';
import type { MeasuredNub } from './measure';
import {
  pictureKey,
  pxPerMm,
  withOwnBlackStrips,
  type ShotInput,
  type StoredPicture,
} from './photos';
import { shrinkPicture } from './smallPicture';
import { readingsOfText, readingsText } from './readings';
import { calibrations, readStore } from './recordStore';
import {
  cancelRefine,
  clearRefineCache,
  getRefine,
  requestRefine,
  setRefineDeps,
} from './refine';
import { hiddenRecord } from './records';
import {
  ATTEMPTS,
  blockOf,
  readingsDiffer,
  recalculateDue,
  stageSignature,
  staleFrom,
  storedPhotos,
  undoRecalculation,
} from './recalculate';
import { runCalibration } from './runCalibration';
import { stamps, STAGES, versionOf, type Stage } from './stages';
import { currentCalibration, currentModel, currentTable } from './store';

const mem = installMemStorage({ enumerable: true });
const { stores, quota } = installFakeIdb();
const PHOTONS = 200;
const COV = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => (i === j ? 0.09 : 0)),
);
const today = { ...STAGES };

let plan: ReturnType<typeof planCard>;
let cells: string[];
let image: ShotInput['image'];
let corners: Corners;
let shot: ShotInput;
/** the reading of the photo as today's reader gives it */
let honest: MeasuredNub[];

beforeAll(async () => {
  vi.stubGlobal('navigator', { locks: fakeLocks() });
  await Sets.resetSetupForTests();
  plan = planCard();
  // the card's colours: a material a third more opaque than the set's estimate, so a fit has something to find
  const truth = currentModel();
  for (const f of truth.filaments) f.mut = f.mut.map((v) => v * 1.3) as RGB;
  cells = plan.nubs.slice(0, plan.cells).map((n) =>
    linToHex(
      predict(
        truth,
        n.recipe.slots.map((s) => s - 1),
        n.recipe.ratios,
        90,
        4000,
      ),
    ),
  );
});
// (a second hook: each has the runner's time limit to itself)
beforeAll(() => {
  const scene = renderScene(plan, {
    width: 2400,
    height: 700,
    size: 0.875,
    noise: 0,
    cells,
  });
  image = scene.image;
  corners = scene.corners;
  const at = {
    image,
    corners,
    cornerCov: COV,
    missing: { black: false, white: false },
  };
  const verdicts: Record<string, string> = {};
  // measured on the app's bases, as the dialog does: the stored errors are on the scale of the stored readings
  const { bases } = calibrationInputs(currentModel(), Sets.activeSet());
  const result = withOwnBlackStrips(
    measureCard(at, plan, bases, verdicts),
    { ...at, verdicts },
    plan,
  );
  shot = { ...at, verdicts, front: false, issues: [], result };
  honest = result.nubs;
});
afterAll(() => {
  removeFakeIdb();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  Object.assign(STAGES, today);
  quota.abortWrites = false;
  mem.clear();
  for (const s of stores.values()) s.clear();
  await Sets.resetSetupForTests();
});

/** An older reader: every patch a fifth too light. */
const biased = (nubs: MeasuredNub[]) =>
  nubs.map((n) => ({
    ...n,
    lin: n.lin.map((v) => v * 1.2) as RGB,
    // the same reading relative to the references, which the lmmap fit takes
    ...(n.rel ? { rel: n.rel.map((v) => v * 1.2) as RGB } : {}),
  }));

type Saved = [Map<string, string>, Map<string, Map<string, unknown>>];
const made = new Map<string, Saved>();
const snapshot = (): Saved => [
  new Map(mem),
  new Map([...stores].map(([k, m]) => [k, structuredClone(m)])),
];
async function restore([local, idb]: Saved) {
  mem.clear();
  for (const [k, v] of local) mem.set(k, v);
  for (const [name, m] of idb) {
    const to = stores.get(name)!;
    to.clear();
    for (const [k, v] of structuredClone(m)) to.set(k, v);
  }
  await Sets.reloadStoredSetup();
}
/** The same calibration as a test before made it, or a new one. */
async function calibrate(read: MeasuredNub[] = honest, cells?: number[]) {
  // a second calibration on top of one is not the state another test starts from
  if (inUse().length) return calibrateNow(read, cells);
  const key = JSON.stringify([read, cells ?? null]);
  const saved = made.get(key);
  if (saved) return restore(saved);
  await calibrateNow(read, cells);
  made.set(key, snapshot());
}
async function calibrateNow(read: MeasuredNub[], cells?: number[]) {
  const had = (await blocks()).length;
  const nubs = combineMeasurements([read]).nubs;
  const outcome = await runCalibration({
    plan,
    measured: nubs,
    accepted: cells ? new Set(cells) : acceptedSet(nubs, [], false),
    cardPhotos: { photos: [read], dropped: [] },
    shots: [
      { ...shot, result: { ...(shot.result as object), nubs: read } as never },
    ],
    photons: PHOTONS,
    workers: 1,
    signal: new AbortController().signal,
  });
  expect(outcome).toBe('applied');
  // the readings and pictures are stored after the run
  await vi.waitFor(async () => {
    expect((await blocks()).length).toBe(had + 1);
    expect(pictures().length).toBeGreaterThan(0);
  });
}
const pictures = () =>
  [...(stores.get('kv')?.keys() ?? [])].filter((k) =>
    k.startsWith(KEYS.photoPrefix),
  );
const inUse = () => Sets.recordsInUse();
const blocks = async () => readingsOfText((await readingsText()) ?? undefined);
const recalculate = (signal = new AbortController().signal) =>
  recalculateDue({ signal, photons: PHOTONS, workers: 1 });
// one above what a result stored today is stamped with (for `read` that is FINDER_READ, not STAGES.read)
const raise = (stage: Stage) =>
  (STAGES[stage] = Math.max(today[stage], versionOf(stamps(stage)[stage])) + 1);
const optics = () =>
  inUse()[0]
    .filaments.map((f) => [f.key, f.mut, f.alb])
    .sort();
const table = () => JSON.stringify(currentTable());
/** median dE00 of the fitted model's walls from the reading of the card, by the fit's own predictor */
function error(): number {
  const obs = buildObservations(
    plan,
    honest.filter((n) => n.index < plan.cells),
  );
  const des = fitAll(currentModel(), obs, {
    free: [],
    fixedAlbedo: true,
    photons: 4000,
  }).after.sort((a, b) => a - b);
  return des[des.length >> 1];
}

/** leave the first readings block with its first `n` readings */
function shorten(n: number) {
  const kv = stores.get('kv')!;
  const stored = JSON.parse(kv.get(KEYS.readings) as string) as {
    blocks: { readings: unknown[] }[];
  };
  stored.blocks[0].readings.length = n;
  kv.set(KEYS.readings, JSON.stringify(stored));
}

/**
 * As an older fit would have left the same readings: other optics for the calibration in use (the table stays).
 */
function otherFit(factor = 1.05) {
  const record = inUse()[0];
  const scale = (f: { mut: number[] }) =>
    (f.mut = f.mut.map((v) => v * factor));
  const store = JSON.parse(mem.get(KEYS.calibrations)!) as {
    records: { id: string; filaments: { mut: number[] }[] }[];
  };
  store.records.find((r) => r.id === record.id)!.filaments.forEach(scale);
  mem.set(KEYS.calibrations, JSON.stringify(store));
  const kv = stores.get('kv')!;
  const readings = JSON.parse(kv.get(KEYS.readings) as string) as {
    blocks: { fittedAt: string; fitted: { mut: number[] }[] }[];
  };
  for (const b of readings.blocks)
    if (b.fittedAt === record.fittedAt) b.fitted.forEach(scale);
  kv.set(KEYS.readings, JSON.stringify(readings));
}

describe('a newer reading method', () => {
  it('reads the pictures again: equal to a fresh calibration, better than the old, and undone by Undo', async () => {
    await calibrate();
    const fresh = optics();
    const freshTable = table();
    const freshError = error();
    mem.clear();
    for (const s of stores.values()) s.clear();
    await Sets.resetSetupForTests();

    await calibrate(biased(honest));
    const old = inUse()[0];
    expect(staleFrom(old, blockOf(old, await blocks())!)).toBeUndefined();
    raise('read');
    expect(staleFrom(old, blockOf(old, await blocks())!)).toBe('read');

    const done = (await recalculate())!;
    expect(done.cards).toHaveLength(1);
    const next = inUse()[0];
    expect(next).toMatchObject({ replaces: old.id, fittedAt: old.fittedAt });
    expect(optics()).toEqual(fresh);
    expect(table()).toBe(freshTable);
    // that this is better than the old one is compared over noise seeds (sims/lmmap_recalc.sim.ts, `reader-*`): one
    // noise-free card does not decide it
    expect(error()).toBeCloseTo(freshError, 6);
    expect(currentCalibration()?.meta.fittedAt).toBe(old.fittedAt);
    // the old one stays selectable
    expect(Sets.filamentHistory(Sets.activeSet().filaments[0])).toEqual([
      expect.objectContaining({ id: next.id, inUse: true }),
      expect.objectContaining({ id: old.id, inUse: false }),
    ]);
    const block = blockOf(next, await blocks())!;
    expect(block.read).toBe(STAGES.read);
    expect(block.picturesOf).toBe(blockOf(old, await blocks())!.id);
    // once
    expect((await recalculate())!.cards).toHaveLength(0);
    // a next version that gives the same result replaces nothing
    raise('fit');
    expect((await recalculate())!.cards).toHaveLength(0);
    expect(inUse()[0].id).toBe(next.id);
  });

  it('Undo brings the old optics and table back, and they are left alone', async () => {
    await calibrate(biased(honest));
    const old = inUse()[0];
    const oldOptics = optics();
    const oldTable = table();
    raise('read');
    const done = (await recalculate())!;
    expect(table()).not.toBe(oldTable);
    await undoRecalculation(done);
    expect(inUse()[0].id).toBe(old.id);
    expect(optics()).toEqual(oldOptics);
    expect(table()).toBe(oldTable);
    expect(calibrations().tried?.[old.id]).toBe(stageSignature());
    expect(hiddenRecord(calibrations(), done.cards[0].id)).toBe(true);
    expect((await recalculate())!.cards).toHaveLength(0);
    expect(Sets.filamentHistory(Sets.activeSet().filaments[0])).toEqual([
      expect.objectContaining({ id: old.id }),
    ]);
  });

  it.each(['damaged', 'wrong', 'missing'] as const)(
    'with a %s picture keeps the stored reading',
    async (what) => {
      await calibrate(biased(honest));
      const before = [optics(), table()];
      const kv = stores.get('kv')!;
      const key = pictures()[0];
      const p = kv.get(key) as { width: number; card: { data: Uint8Array } };
      if (what === 'missing') kv.delete(key);
      else if (what === 'wrong') kv.set(key, { ...p, width: p.width + 1 });
      else
        kv.set(key, {
          ...p,
          card: { ...p.card, data: p.card.data.slice(0, 50) },
        });
      raise('read');
      expect((await recalculate())!.cards).toHaveLength(0);
      expect([optics(), table()]).toEqual(before);
    },
  );
});

describe('newer combining, fit and light model', () => {
  it.each(['combine', 'fit', 'model'] as const)(
    '%s: the result is the fresh calibration, stamped',
    async (stage) => {
      await calibrate();
      const fresh = [optics(), table()];
      if (stage === 'fit') otherFit();
      const old = inUse()[0];
      raise(stage);
      const done = (await recalculate())!;
      // combining the same photos alike gives the same readings: nothing to replace
      expect(done.cards).toHaveLength(stage === 'combine' ? 0 : 1);
      expect([optics(), table()]).toEqual(fresh);
      if (stage !== 'combine')
        expect(inUse()[0]).toMatchObject({
          [stage]: STAGES[stage],
          replaces: old.id,
        });
      expect((await recalculate())!.cards).toHaveLength(0);
    },
  );

  it('recalculates from the readings of a block without kept photos', async () => {
    await calibrate();
    const kv = stores.get('kv')!;
    const stored = JSON.parse(kv.get(KEYS.readings) as string) as {
      blocks: Record<string, unknown>[];
    };
    const [b] = stored.blocks;
    const all = storedPhotos(b as never, plan);
    delete b.shots;
    const fromReadings = storedPhotos(b as never, plan);
    for (const n of fromReadings[0]) {
      const was = all[0].find((x) => x.index === n.index)!;
      expect(n.lin).toEqual(was.lin);
      // the reference strips' own patches carry no error
      expect(!!n.se).toBe(!!was.se);
      n.se?.forEach((v, c) => expect(v).toBeCloseTo(was.se![c], 10));
    }
    kv.set(KEYS.readings, JSON.stringify(stored));
    const fresh = optics();
    otherFit();
    raise('fit');
    expect((await recalculate())!.cards).toHaveLength(1);
    expect(optics()).toEqual(fresh);
  });
});

describe('what is left alone', () => {
  it('a calibration a later one has replaced', async () => {
    await calibrate(biased(honest));
    const first = inUse()[0].id;
    await calibrate();
    const second = inUse()[0].id;
    otherFit();
    raise('fit');
    const done = (await recalculate())!;
    expect(done.cards.map((c) => c.old)).toEqual([second]);
    expect(calibrations().tried?.[first]).toBeUndefined();
  });

  it('a calibration whose readings no longer determine its filaments', async () => {
    await calibrate();
    const old = inUse()[0];
    shorten(2);
    const before = [optics(), table()];
    raise('fit');
    expect((await recalculate())!.cards).toHaveLength(0);
    expect([optics(), table()]).toEqual(before);
    expect(calibrations().tried?.[old.id]).toBe(stageSignature());
  });

  it('everything, when storage is full', async () => {
    await calibrate();
    otherFit();
    const before = [optics(), table(), readStore().store.records.length];
    raise('fit');
    quota.abortWrites = true;
    const set = localStorage.setItem.bind(localStorage);
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await recalculate().catch(() => null);
    spy.mockRestore();
    void set;
    expect([optics(), table(), readStore().store.records.length]).toEqual(
      before,
    );
  });

  it('a run stopped on the way, which the next one finishes', async () => {
    await calibrate();
    otherFit();
    const before = [optics(), table()];
    raise('fit');
    const ac = new AbortController();
    await expect(
      recalculateDue({
        signal: ac.signal,
        photons: PHOTONS,
        workers: 1,
        onProgress: () => ac.abort(),
      }),
    ).rejects.toThrow();
    expect([optics(), table()]).toEqual(before);
    expect(calibrations().tried).toBeUndefined();
    expect((await recalculate())!.cards).toHaveLength(1);
  });

  it('in a second tab while one is at it', async () => {
    await calibrate();
    otherFit();
    raise('fit');
    const [a, b] = await Promise.all([recalculate(), recalculate()]);
    expect([a, b].filter((x) => x === null)).toHaveLength(1);
    expect((a ?? b)!.cards).toHaveLength(1);
  });
});

describe('what is left alone, and the refinement of its table', () => {
  it.each(['replaced', 'kept'] as const)(
    'waits while the calibration is recalculated, and goes on with the %s one',
    async (what) => {
      await calibrate();
      const bake = vi.fn(async (_m: unknown, specs: unknown[]) =>
        specs.map(() => [0.5, 0.5, 0.5] as RGB),
      );
      clearRefineCache();
      const restoreDeps = setRefineDeps({ bake, debounceMs: 0 });
      // a calibration with fewer than its filaments determined is kept as it is
      otherFit();
      if (what === 'kept') shorten(2);
      raise('fit');
      const id = inUse()[0].id;
      let asked = false;
      const done = (await recalculateDue({
        signal: new AbortController().signal,
        photons: PHOTONS,
        workers: 1,
        // the palette asks while the calibration is at work
        onProgress: () => {
          if (asked) return;
          asked = true;
          requestRefine([{ slots: [1, 2], ratios: [0.5, 0.5] }]);
        },
        ready: async () => {
          await new Promise((r) => setTimeout(r, 20));
          expect(bake).not.toHaveBeenCalled();
        },
      }))!;
      expect(asked).toBe(true);
      expect(done.cards).toHaveLength(what === 'kept' ? 0 : 1);
      expect(inUse()[0].id === id).toBe(what === 'kept');
      await vi.waitFor(() => expect(bake).toHaveBeenCalled());
      await vi.waitFor(() => expect(getRefine()).toBeNull());
      cancelRefine();
      restoreDeps();
    },
  );
});

describe('partial calibrations and shared filaments', () => {
  it('a partial one stays partial and keeps the filaments held fixed', async () => {
    const cells = plan.nubs
      .filter((n) => n.index < plan.cells && !n.recipe.slots.includes(1))
      .map((n) => n.index);
    await calibrate(honest, cells);
    const old = inUse()[0];
    expect(old.filaments.length).toBeLessThan(5);
    const fresh = [optics(), table()];
    otherFit();
    raise('fit');
    expect((await recalculate())!.cards).toHaveLength(1);
    expect([optics(), table()]).toEqual(fresh);
    expect(currentCalibration()?.meta.partial).toBe(true);
  });

  it('every set that shows the calibration gets its table with it', async () => {
    await calibrate(biased(honest));
    const first = Sets.activeSet().id;
    await Sets.copySet(Sets.activeSet(), 'Copy');
    await Sets.setupSettled();
    const copy = Sets.activeSet().id;
    expect(copy).not.toBe(first);
    const shown = () => JSON.stringify(currentTable().recipes[20]);
    const oldCopy = shown();
    await Sets.selectSet(first);
    raise('read');
    const done = (await recalculate())!;
    expect(done.cards[0].before.length).toBe(2);
    await Sets.selectSet(copy);
    await Sets.setupSettled();
    expect(shown()).not.toBe(oldCopy);
    expect(Sets.getRebake()).toBeNull();
  });

  it('a damaged store of pictures blocks nothing else', async () => {
    await calibrate();
    stores.get('kv')!.set(pictureKey('x', 'y', 1), 'nonsense');
    otherFit();
    raise('fit');
    expect((await recalculate())!.cards).toHaveLength(1);
  });
});

describe('a recalculation and what it may not do', () => {
  const stored = () => calibrations().tried ?? {};
  const runs = async () => {
    const seen: number[] = [];
    const done = await recalculateDue({
      signal: new AbortController().signal,
      photons: PHOTONS,
      workers: 1,
      onProgress: (f) => seen.push(f),
    });
    return { done: done!, seen };
  };

  it('same readings under the same fit: kept, marked, nothing fitted', async () => {
    await calibrate();
    const old = inUse()[0];
    const before = [optics(), table()];
    raise('read');
    const { done, seen } = await runs();
    expect(done.cards).toHaveLength(0);
    // only the reading of the pictures
    expect(Math.max(0, ...seen)).toBeLessThan(0.05 + 1e-9);
    expect([optics(), table()]).toEqual(before);
    expect(stored()[old.id]).toBe(stageSignature());
  });

  it('a small copy of a picture does not replace the stored readings', async () => {
    await calibrate(biased(honest));
    const kv = stores.get('kv')!;
    for (const key of pictures()) {
      const p = kv.get(key) as StoredPicture;
      kv.set(key, await shrinkPicture(p, pxPerMm(corners, plan)));
    }
    const before = [optics(), table()];
    raise('read');
    expect((await recalculate())!.cards).toHaveLength(0);
    expect([optics(), table()]).toEqual(before);
    // a newer fit works on the stored numbers
    otherFit();
    raise('fit');
    expect((await recalculate())!.cards).toHaveLength(1);
    // with the reading's own version: the pictures were not what it was made from
    expect(versionOf(blockOf(inUse()[0], await blocks())!.read)).toBeLessThan(
      STAGES.read,
    );
  });

  it('readings differ only beyond their errors, photo by photo', () => {
    const cells = new Set(honest.map((n) => n.index));
    const moved = (k: number) => [
      honest.map((n) => ({
        ...n,
        lin: n.lin.map((v, c) => v + k * (n.se?.[c] ?? 0)) as RGB,
      })),
    ];
    expect(readingsDiffer([honest], moved(0.5), cells)).toBe(false);
    expect(readingsDiffer([honest], moved(20), cells)).toBe(true);
    expect(readingsDiffer([honest], [honest.slice(1)], cells)).toBe(true);
    expect(readingsDiffer([honest], [honest, honest], cells)).toBe(true);
  });

  it('an error leaves it due, for at most three starts', async () => {
    await calibrate();
    otherFit();
    raise('fit');
    const broken = vi
      .spyOn(Sets, 'tableBase')
      .mockRejectedValue(new Error('read failed'));
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let start = 0; start < ATTEMPTS + 2; start++)
      expect((await recalculate())!.cards).toHaveLength(0);
    expect(broken).toHaveBeenCalledTimes(ATTEMPTS);
    expect(stored()).toEqual({});
    broken.mockRestore();
    quiet.mockRestore();
    // a new version has its own starts
    raise('model');
    expect((await recalculate())!.cards).toHaveLength(1);
  });

  it('with no room, nothing is calculated and no picture is given up', async () => {
    await calibrate();
    otherFit();
    raise('fit');
    const had = pictures();
    quota.abortWrites = true;
    const { done, seen } = await runs();
    expect(done.cards).toHaveLength(0);
    expect(seen).toEqual([]);
    expect(pictures()).toEqual(had);
    expect(calibrations().attempts).toBeUndefined();
    quota.abortWrites = false;
    expect((await recalculate())!.cards).toHaveLength(1);
  });

  it('a result that was taken back is not made again, nor announced', async () => {
    await calibrate(biased(honest));
    const old = inUse()[0].id;
    raise('read');
    await undoRecalculation((await recalculate())!);
    raise('combine');
    const records = calibrations().records.length;
    const { done, seen } = await runs();
    expect(done.cards).toHaveLength(0);
    // no table is baked for it
    expect(Math.max(0, ...seen)).toBeLessThan(0.6 + 1e-9);
    expect(calibrations().records).toHaveLength(records);
    expect(inUse()[0].id).toBe(old);
    expect(stored()[old]).toBe(stageSignature());
  });

  it('Undo after a filament is forgotten does not bring its calibration back', async () => {
    await calibrate(biased(honest));
    raise('read');
    const done = (await recalculate())!;
    await Sets.forgetCalibration(Sets.activeSet().filaments[0]);
    await Sets.setupSettled();
    await undoRecalculation(done);
    await Sets.setupSettled();
    expect(Sets.calibrationStatus().map((x) => x.calibrated)).toEqual(
      Sets.activeSet().filaments.map((_, i) => i > 0),
    );
  });

  it('progress only goes forward, to the end', async () => {
    await calibrate(biased(honest));
    raise('read');
    const { seen } = await runs();
    // the parts meet at the same fraction, up to rounding
    seen.forEach((f, i) =>
      expect(f).toBeGreaterThan((seen[i - 1] ?? 0) - 1e-9),
    );
    expect(seen.at(-1)).toBeGreaterThan(0.6);
    expect(seen.at(-1)).toBeLessThanOrEqual(1);
  });
});
