// The readings kept beside a calibration: a refit from the serialised block gives the same parameters, the block
// travels with its record through the setup file, and it is the first thing given up when storage is full.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultModel } from '../../../tests/fixtures/historical/ownerFit';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import type { RGB } from '../color';
import { PRESETS, type FilamentSet } from '../filaments';
import { fitAll } from '../lightmodel/calibrate';
import { modelFromSnapshot } from '../lightmodel/material';
import { bakeSnapshot } from '../lightmodel/bakeCore';
import { cloneModel, predict, type Model } from '../lightmodel/model';
import * as Sets from '../sets';
import { KEYS, storageNotice } from '../state/storage';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from '../userState/file';
import { writeUserState } from '../userState/runtime';
import { parseUserState, type UserState } from '../userState/schema';
import { buildUserStateFromLegacy, readLegacyTexts } from '../userState/store';
import { planCard, type CardPlan } from './card';
import { combineMeasurements } from './combine';
import { cleanStartModel, fitOptions } from './inputs';
import { fitKey } from './library';
import { lookupFit } from './records';
import { calibrations } from './recordStore';
import type { MeasuredNub } from './measure';
import { buildObservations } from './observations';
import * as Cal from './store';
import {
  addReadings,
  draftReadings,
  parseReadings,
  readingsOfText,
  readingsText,
  refitInputs,
  type ReadingsBlock,
  type ReadingsDraft,
} from './readings';

const mem = installMemStorage({ enumerable: true });
let idb = installFakeIdb();
let now = Date.parse('2026-01-01T00:00:00Z');
const tick = () => vi.setSystemTime(new Date((now += 86_400_000)));
const freshDevice = () => {
  mem.clear();
  idb = installFakeIdb();
};
beforeEach(() => {
  freshDevice();
  vi.useFakeTimers({ toFake: ['Date'] });
  tick();
});
afterEach(async () => {
  vi.useRealTimers();
  await Sets.resetSetupForTests();
  removeFakeIdb();
});

const PHOTONS = 100;
const setOf = (id: string, name = id): FilamentSet => ({
  ...(JSON.parse(
    JSON.stringify(PRESETS.find((p) => p.id === 'cmy')!),
  ) as FilamentSet),
  id,
  name,
});

/** Three photos of a card printed with a model that differs from the fit's start, with made-up photo noise. */
function photosOf(plan: CardPlan, truth: Model): MeasuredNub[][] {
  const cells = plan.nubs.map((n, i) => ({
    index: n.index,
    lin: predict(
      truth,
      n.recipe.slots.map((s) => s - 1),
      n.recipe.ratios,
      90,
      400,
      100 + i,
    ),
  }));
  return [0.97, 1, 1.04].map((gain) =>
    cells.map(({ index, lin }) => {
      const v = lin.map((x, c) => x * gain * (1 + c / 300)) as RGB;
      return {
        index,
        raw: v,
        lin: v,
        norm: 'card' as MeasuredNub['norm'],
        whiteBase: [0.8, 0.8, 0.8] as RGB,
        blackBase: [0.02, 0.02, 0.02] as RGB,
        rel: v.map((x) => (x - 0.02) / 0.78) as RGB,
        relSe: [0.004, 0.004, 0.005] as RGB,
        refK: [0.03, 0.03, 0.03] as RGB,
        refW: [0.7, 0.7, 0.7] as RGB,
        se: [0.003, 0.003, 0.004] as RGB,
      };
    }),
  );
}

interface Run {
  draft: ReadingsDraft;
  model: Model;
}
/** A card calibration of the active set the way the dialog runs it, recorded with its readings. */
async function calibrate(photons = PHOTONS): Promise<Run> {
  const set = Sets.activeSet();
  const plan = planCard();
  const free = set.filaments.map((_, i) => i);
  const truth = cloneModel(Cal.currentModel());
  truth.filaments.forEach((f) => {
    f.mut = f.mut.map((x, c) => x * [1.6, 0.7, 1.2][c]) as RGB;
  });
  const photos = photosOf(plan, truth);
  const combined = combineMeasurements(photos);
  const start = await cleanStartModel(Cal.currentModel(), set, free, {
    photons,
  });
  const options = fitOptions(free, photons);
  const draft = draftReadings({
    plan,
    measured: combined.nubs,
    photos,
    dropped: combined.dropped,
    start,
    options,
  });
  // the fit worker receives the model as a snapshot
  const { model } = fitAll(
    modelFromSnapshot(bakeSnapshot(start)),
    buildObservations(plan, combined.nubs),
    options,
  );
  await Sets.recordFit(
    model,
    free,
    undefined,
    undefined,
    { fittedAt: new Date().toISOString() },
    draft,
  );
  await readingsText();
  return { draft, model };
}

const stored = async (): Promise<ReadingsBlock[]> =>
  readingsOfText((await readingsText()) ?? undefined);
const state = async (): Promise<UserState> =>
  (await buildUserStateFromLegacy()).state;
const refit = (b: ReadingsBlock) => {
  const { model, obs, options } = refitInputs(b);
  return fitAll(model, obs, options).model;
};
const wipe = async () => {
  freshDevice();
  await Sets.resetSetupForTests();
};

describe('readings of a calibration', () => {
  it('keeps why a reading was left out', () => {
    const plan = planCard();
    const n: MeasuredNub = {
      index: 0,
      raw: [0.3, 0.3, 0.3],
      lin: [0.3, 0.3, 0.3],
    };
    const draft = draftReadings({
      plan,
      measured: [n],
      photos: [[n], [n]],
      dropped: [{ cell: 0, photo: 2, kind: 'glare' }],
      start: defaultModel,
      options: fitOptions([0], 100),
    });
    expect(draft.readings[0].photos.map((p) => [p.used, p.why])).toEqual([
      [true, undefined],
      [false, 'glare'],
    ]);
  });

  it('a refit from the setup file, on a cleared device, gives the fitted parameters bit for bit', async () => {
    await Sets.saveSet(setOf('a'));
    const run = await calibrate();
    const before = run.draft.start;
    const text = await exportUserStateText();
    await wipe();
    await applyImport(await planImport(readUserStateFile(text)), false);

    const record = (await state()).calibrations.find((c) => c.readings)!;
    const block = record.readings!;
    expect(block.start).toEqual(before);
    expect(block.readings).toHaveLength(planCard().nubs.length);
    expect(block.readings[0].photos.map((p) => p.photo)).toEqual([1, 2, 3]);
    expect(block.filaments.map((f) => f.key)).toEqual(
      record.filaments.map((f) => f.key),
    );
    const again = refit(block);
    expect(again.filaments).toStrictEqual(run.model.filaments);
    block.fitted.forEach((f, i) => {
      expect(again.filaments[i].mut).toStrictEqual(f.mut);
      expect(again.filaments[i].alb).toStrictEqual(f.alb);
    });
    // nothing of a photo but its number
    expect(JSON.stringify(block)).not.toMatch(/thumb|fileName|exif|data:/i);
  }, 120_000);

  it('planned photons (no override) and freed pairs are reproduced too', async () => {
    const start = cloneModel(defaultModel);
    const plan = {
      planId: 'p',
      design: 'd',
      nubs: [[1], [3], [1, 3]].map((slots, index) => ({
        index,
        recipe: { slots, ratios: slots.map(() => 1 / slots.length) },
      })),
    } as unknown as CardPlan;
    const measured = [
      [0.1, 0.3, 0.5],
      [0.6, 0.5, 0.1],
      [0.1, 0.25, 0.08],
    ].map((lin, index) => ({ index, raw: lin, lin }) as MeasuredNub);
    const options = fitOptions([0, 2], null, [
      [0, 0],
      [2, 2],
    ]);
    const a = fitAll(start, buildObservations(plan, measured), options);
    const block = JSON.parse(
      JSON.stringify(
        draftReadings({
          plan,
          measured,
          photos: [measured],
          dropped: [],
          start,
          options,
        }),
      ),
    ) as ReadingsDraft;
    const {
      model,
      obs,
      options: o,
    } = refitInputs({
      ...block,
    } as ReadingsBlock);
    expect(fitAll(model, obs, o).model).toStrictEqual(a.model);
  }, 120_000);

  it('records, matching and the mirrored state are what they are without readings', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    const withThem = await state();
    idb.stores.get('kv')!.delete(KEYS.readings);
    const without = await state();
    expect(withThem.calibrations.map(({ readings: _r, ...c }) => c)).toEqual(
      without.calibrations,
    );
    expect(without.calibrations.some((c) => c.readings)).toBe(false);
    expect('supersededReadings' in without).toBe(false);
  }, 60_000);

  it('the mirrored user state leaves them out', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    await writeUserState();
    expect(mem.get(KEYS.userState)).not.toContain('"readings"');
  }, 60_000);

  it('old states and files without readings load unchanged; a malformed block is dropped, not its calibration', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    const s = await state();
    const old = JSON.parse(JSON.stringify(s)) as UserState;
    for (const c of old.calibrations) delete c.readings;
    const parsed = parseUserState(old);
    expect(parsed.problems).toEqual([]);
    expect(parsed.state).toEqual(old);

    const good = s.calibrations.find((c) => c.readings)!.readings!;
    for (const broken of [
      'x',
      { ...good, schema: 2 },
      { ...good, start: {} },
      { ...good, readings: [{ cell: 0, slots: [9], ratios: [1] }] },
    ]) {
      const doc = JSON.parse(JSON.stringify(s)) as Record<string, any>;
      doc.calibrations.find((c: any) => c.readings).readings = broken;
      doc.supersededReadings = [broken, good];
      const r = parseUserState(doc);
      expect(r.state!.calibrations).toEqual(old.calibrations);
      expect(r.state!.supersededReadings).toEqual([good]);
      expect(r.problems.length).toBe(2);
    }
    expect(parseReadings(good)).toEqual(good);
  }, 60_000);

  it('a refit of the set keeps the old readings, and both travel with the right record', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    tick();
    await calibrate();
    const s = await state();
    const [first, second] = (await stored()).map((b) => b.fittedAt);
    // both calibrations are kept as records, so none of the readings are superseded
    expect(s.supersededReadings).toBeUndefined();
    expect(
      s.calibrations
        .flatMap((c) => (c.readings ? [[c.fittedAt, c.readings.fittedAt]] : []))
        .sort(),
    ).toEqual([
      [first, first],
      [second, second],
    ]);
  }, 60_000);

  for (const replace of [false, true])
    it(`import that ${replace ? 'uses the file' : 'keeps this device'} on a conflict mixes no readings`, async () => {
      await Sets.saveSet(setOf('a'));
      await calibrate();
      const text = await exportUserStateText();
      const fileBlock = (await stored())[0];
      await wipe();
      // the same set id with another name, calibrated here later
      tick();
      await Sets.saveSet(setOf('a', 'here'));
      await calibrate(2 * PHOTONS);
      const hereBlock = (await stored()).find((b) => b.id !== fileBlock.id)!;
      const plan = await planImport(readUserStateFile(text));
      // the set, and each of its filaments whose calibration in use the file would replace
      expect(plan.conflicts.map((c) => c.kind)).toEqual([
        'loadout',
        'calibration',
        'calibration',
        'calibration',
      ]);
      await applyImport(plan, replace);
      await applyImport(await planImport(readUserStateFile(text)), replace);

      expect((await stored()).map((b) => b.id).sort()).toEqual(
        [fileBlock.id, hereBlock.id].sort(),
      );
      const s = await state();
      for (const c of s.calibrations)
        if (c.readings) expect(c.readings.fittedAt).toBe(c.fittedAt);
      expect(
        [
          ...s.calibrations.flatMap((c) => c.readings?.id ?? []),
          ...(s.supersededReadings ?? []).map((b) => b.id),
        ].sort(),
      ).toEqual([fileBlock.id, hereBlock.id].sort());
    }, 120_000);
});

describe('the readings store', () => {
  const size = () =>
    ((idb.stores.get('kv')!.get(KEYS.readings) as string) ?? '').length;
  /** IndexedDB that refuses a readings text longer than `room` characters. */
  function quota(room: number) {
    const kv = idb.stores.get('kv')!;
    const set = kv.set.bind(kv);
    kv.set = (k, v) => {
      if (k === KEYS.readings && (v as string).length > room)
        throw new DOMException('full', 'QuotaExceededError');
      return set(k, v);
    };
    return () => void (kv.set = set);
  }

  it('when storage is full, gives up superseded blocks oldest first and keeps the calibration', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    tick();
    await calibrate();
    const [b1, b2] = await stored();
    // room for two blocks, not three
    const restore = quota(size() * 1.2);
    try {
      tick();
      await calibrate();
    } finally {
      restore();
    }
    const left = await stored();
    expect(left.map((b) => b.id)).not.toContain(b1.id);
    expect(left.map((b) => b.id)).toContain(b2.id);
    expect(left).toHaveLength(2);
    const key = fitKey(Sets.activeSet().filaments[0]);
    expect(lookupFit(calibrations(), key, 'bambu-p3c').record?.fittedAt).toBe(
      left[1].fittedAt,
    );
    expect(mem.get(KEYS.calibrations)).toContain(left[1].fittedAt);
  }, 60_000);

  it('a block that cannot be stored at all leaves what is stored', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    const [b] = await stored();
    const restore = quota(0);
    try {
      await addReadings([{ ...b, id: 'other' }]);
    } finally {
      restore();
    }
    expect((await stored()).map((x) => x.id)).toEqual([b.id]);
  }, 60_000);

  it('holds readings it cannot store for the setup file, says so, and stores them later', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    const ids = async () => (await stored()).map((x) => x.id);
    const b = (await stored()).at(-1)!;
    const restore = quota(0);
    try {
      await addReadings([{ ...b, id: 'held' }]);
    } finally {
      restore();
    }
    expect(storageNotice()).toBe('readings');
    expect(await ids()).not.toContain('held');
    const saved = (await readLegacyTexts())[KEYS.readings];
    expect(readingsOfText(saved).map((x) => x.id)).toContain('held');
    await addReadings([{ ...b, id: 'later' }]);
    expect(storageNotice()).toBeNull();
    expect(await ids()).toEqual(expect.arrayContaining(['held', 'later']));
  }, 60_000);

  it('takes no localStorage room, and without IndexedDB the calibration is saved without them', async () => {
    await Sets.saveSet(setOf('a'));
    await calibrate();
    expect(mem.has(KEYS.readings)).toBe(false);
    removeFakeIdb();
    tick();
    await calibrate();
    expect(mem.has(KEYS.readings)).toBe(false);
    expect(mem.get(KEYS.calibrations)).toContain(new Date(now).toISOString());
  }, 60_000);
});
