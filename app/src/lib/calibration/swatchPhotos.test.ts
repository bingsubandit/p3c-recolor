// What a correction read from swatch photos keeps (swatchPhotos.ts), on seeded synthetic photos: read again, it
// gives the same colours (the criteria of the card pictures, photos.slow.test.ts), through a setup file too, and it
// goes with its correction once that cannot be taken back.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  base,
  bytes,
  cellWindow,
  COV,
  meanLight,
  shoot,
  truthOf,
  type Base,
} from '../../../tests/helpers/cardPictureScene';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import type { RGB } from '../color';
import * as Corr from '../corrections';
import * as Sets from '../sets';
import { KEYS } from '../state/storage';
import { clearSetup, restoreCleared } from '../userState/clear';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from '../userState/file';
import { setupFingerprint } from '../userState/fileStatus';
import { cardReadings, measureCard } from './cardMeasure';
import { combineMeasurements } from './combine';
import { recalculateSwatch, undoRecalculation } from './recalculate';
import { knownDesign } from './cardDesigns';
import {
  encodePicture,
  pictureKey,
  pxPerMm,
  readPicture,
  withOwnBlackStrips,
  type ShotInput,
  type StoredPicture,
} from './photos';
import { pictureOrder } from './pictureOrder';
import { FINDER_READ } from './stages';
import { shrinkPicture } from './smallPicture';
import {
  planSwatch,
  swatchMeasurements,
  type SwatchColor,
  type SwatchPlan,
} from './swatch';
import {
  rereadSwatch,
  putSwatchReading,
  saveSwatchReading,
  swatchReadings,
} from './swatchPhotos';
import { swatchBlock, type SwatchReading } from './swatchRecord';
import type { MeasuredNub } from './measure';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
vi.stubGlobal('navigator', { locks: fakeLocks() });
afterAll(() => {
  removeFakeIdb();
  vi.unstubAllGlobals();
});

const MIXES: [number[], number[]][] = [
  [[1], [1]],
  [[2], [1]],
  [
    [1, 2],
    [0.5, 0.5],
  ],
  [
    [2, 3],
    [0.5, 0.5],
  ],
  [
    [1, 3],
    [0.75, 0.25],
  ],
  [
    [3, 5],
    [0.5, 0.5],
  ],
];
const colors: SwatchColor[] = MIXES.map(([slots, ratios], i) => ({
  id: i + 1,
  target: '#112233',
  recipe: { slots, ratios },
  area: 0.1,
}));
const swatch = (): SwatchPlan => planSwatch(colors)!;
const SCENE = { width: 1600, height: 900, size: 0.65 };

let scene: Base;
const sceneOf = () => (scene ??= base(SCENE, swatch().cards[0].plan));

/** One photo as the marker holds it (CardMarker). */
function shot(raw: boolean, noise: number, seed: number) {
  const s = swatch(),
    plan = s.cards[0].plan,
    b = sceneOf();
  const input = {
    image: shoot(b, raw, noise, seed),
    corners: b.corners,
    cornerCov: COV,
    missing: { black: false, white: false },
  };
  const verdicts: Record<string, string> = {};
  const result = withOwnBlackStrips(
    measureCard(input, plan, {}, verdicts),
    { ...input, verdicts },
    plan,
  );
  const held: ShotInput = {
    ...input,
    front: false,
    verdicts,
    result,
    issues: [],
  };
  return { input: held, nubs: cardReadings(result, plan), s };
}

/** Apply the measured colours of these photos, as the dialog does. */
async function apply(photos: ReturnType<typeof shot>[]) {
  const s = swatch();
  const combined = combineMeasurements(photos.map((p) => p.nubs));
  const rows = swatchMeasurements(s, combined.nubs as MeasuredNub[]);
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) Corr.setFromMeasurement(r.key, r.lin);
  await saveSwatchReading({
    swatch: s,
    scale: {},
    shots: [photos.map((p) => p.input)],
    dropped: [combined.dropped],
    applied: rows.flatMap((r) => Corr.linkOf(r.key) ?? []),
  });
  return rows;
}

const kv = () => stores.get('kv')!;
const pictureKeys = () =>
  ([...kv().keys()] as string[]).filter((k) => k.startsWith(KEYS.photoPrefix));
const only = async (): Promise<SwatchReading> => {
  const all = await swatchReadings();
  expect(all).toHaveLength(1);
  return all[0];
};
const settled = async (records: number, pictures: number) =>
  vi.waitFor(async () => {
    expect(await swatchReadings()).toHaveLength(records);
    expect(pictureKeys()).toHaveLength(pictures);
  });

beforeEach(async () => {
  Corr.clearAll();
  await new Promise((r) => setTimeout(r, 20));
  await Sets.resetSetupForTests();
  mem.clear();
  kv()?.clear();
  Corr.loadPersisted();
  await Sets.restoreSetup();
});

describe('the photos behind corrections read from a swatch', () => {
  it('8-bit: read again, exactly the colours recorded', async () => {
    const rows = await apply([shot(false, 1, 1), shot(false, 1, 2)]);
    const r = await only();
    expect([r.read, r.combine]).toEqual([FINDER_READ, 2]);
    expect(
      knownDesign(JSON.parse(JSON.parse(r.plan).cards[0].plan).design),
    ).toBe(true);
    expect(r.cards[0].shots.map((s) => s.photo)).toEqual([1, 2]);
    expect(r.cards[0].shots[0].measured!.nubs.length).toBeGreaterThan(0);
    expect(pictureKeys()).toHaveLength(2);
    const again = (await rereadSwatch(r))!;
    expect(again.map((x) => [x.key, x.lin])).toEqual(
      rows.map((x) => [x.key, x.lin]),
    );
    expect(r.applied.map((a) => a.lin)).toEqual(
      rows.map((x) => Corr.getObserved(x.key)),
    );
  }, 60_000);

  // photos.slow.test.ts: squared error against the truth at most 11% above that of the photo itself
  it('RAW: read again as close to the truth, no mix lost', async () => {
    const noise = 1;
    const b = sceneOf(),
      plan = swatch().cards[0].plan;
    const truth = truthOf(b, true, noise, plan);
    let full = 0,
      stored = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const photo = shot(true, noise, seed);
      const rows = await apply([photo]);
      const all = await swatchReadings();
      const again = (await rereadSwatch(all[all.length - 1]))!;
      expect(again.map((x) => x.nub)).toEqual(rows.map((x) => x.nub));
      rows.forEach((x, i) => {
        const t = truth.get(x.nub)!;
        const se = photo.nubs.find((n) => n.index === x.nub)!.se!;
        for (let c = 0; c < 3; c++) {
          full += ((x.lin[c] - t[c]) / se[c]) ** 2;
          stored += ((again[i].lin[c] - t[c]) / se[c]) ** 2;
        }
      });
    }
    expect(stored / full).toBeLessThan(1.11);
  }, 400_000);

  it('a newer reading method gives the corrections its values, and Undo the old ones', async () => {
    const photos = [shot(false, 1, 1), shot(false, 1, 2)];
    // an older reader: every patch a tenth too light
    const rows = await apply(
      photos.map((p) => ({
        ...p,
        nubs: p.nubs.map((n) => ({
          ...n,
          lin: n.lin.map((v) => v * 1.1) as RGB,
        })),
      })),
    );
    // and its readings, as that reader stored them
    const saved = await only();
    for (const c of saved.cards)
      for (const facts of c.shots)
        for (const n of facts.measured!.nubs as { lin: number[] }[])
          n.lin = n.lin.map((v) => v * 1.1);
    await putSwatchReading(saved);
    const honest = swatchMeasurements(
      swatch(),
      combineMeasurements(photos.map((p) => p.nubs)).nubs,
    );
    const shown = () => rows.map((r) => Corr.getObserved(r.key));
    const old = shown();
    const record = await only();
    const change = (await recalculateSwatch(record))!;
    expect(shown()).toEqual(honest.map((r) => r.lin));
    expect((await only()).applied.map((a) => a.lin)).toEqual(shown());
    // nothing left to change
    expect(await recalculateSwatch(await only())).toBeNull();
    await undoRecalculation({ cards: [], swatches: [change] });
    expect(shown()).toEqual(old);
    expect(await only()).toEqual(record);
  }, 60_000);

  it('goes through a setup file, with the small copy of its pictures', async () => {
    const rows = await apply([shot(false, 1, 1), shot(false, 1, 2)]);
    const record = await only();
    const stored = pictureKeys().map((k) => kv().get(k) as StoredPicture);
    const text = await exportUserStateText();
    const file = readUserStateFile(text);
    expect(file.swatchReadings).toEqual([record]);
    expect(file.pictures).toHaveLength(2);
    const { swatchReadings: _s, ...without } = file;
    expect(setupFingerprint(file)).toBe(setupFingerprint(without));
    console.log(
      'bytes per swatch photo: full picture',
      stored.map((p) => bytes(p as never)),
      'in the file',
      file.pictures!.map((p) => JSON.stringify(p).length),
      'record',
      JSON.stringify(record).length,
    );

    // another device: nothing here
    Corr.clearAll();
    await settled(0, 0);
    await Sets.resetSetupForTests();
    mem.clear();
    Corr.loadPersisted();
    await Sets.restoreSetup();
    await applyImport(await planImport(file), true);
    expect(await only()).toEqual(record);
    expect(rows.map((r) => Corr.getObserved(r.key))).toEqual(
      record.applied.map((a) => a.lin),
    );
    expect(pictureKeys()).toHaveLength(2);
    expect('small' in (kv().get(pictureKeys()[0]) as object)).toBe(true);
    // saving what was loaded keeps them
    expect(readUserStateFile(await exportUserStateText()).pictures).toEqual(
      file.pictures,
    );
  }, 60_000);

  // photos.slow.test.ts: the light of each cell moves by no more than sqrt(2 / 46) of its repeat variance
  it.each([false, true])(
    'the small copy gives each mix the light of the full picture (raw: %s)',
    async (raw) => {
      const b = sceneOf(),
        plan = swatch().cards[0].plan;
      const windows = plan.nubs
        .slice(0, plan.cells)
        .map((n) => cellWindow(b, n, plan));
      const full: number[][] = [],
        small: number[][] = [];
      for (let seed = 1; seed <= 6; seed++) {
        const picture = await encodePicture(
          { image: shoot(b, raw, 1, seed), corners: b.corners },
          plan,
        );
        const copy = await shrinkPicture(picture, pxPerMm(b.corners, plan));
        full.push(meanLight(await readPicture(picture), windows));
        small.push(meanLight(await readPicture(copy), windows));
      }
      let change = 0,
        repeat = 0;
      full[0].forEach((_, v) => {
        const mean3 = (a: number[][]) => (a[0][v] + a[1][v] + a[2][v]) / 3;
        const all = full.map((a) => a[v]);
        const m = all.reduce((s, x) => s + x, 0) / all.length;
        repeat +=
          all.reduce((s, x) => s + (x - m) ** 2, 0) / (all.length - 1) / 3;
        change += (mean3(small) - mean3(full)) ** 2;
      });
      expect(change / repeat).toBeLessThanOrEqual(Math.sqrt(2 / 46));
    },
    120_000,
  );

  it('stays through Clear and its undo, and goes once a correction cannot be taken back', async () => {
    await apply([shot(false, 1, 1)]);
    const record = await only();
    await clearSetup();
    Corr.loadPersisted();
    await settled(0, 1);
    await restoreCleared();
    Corr.loadPersisted();
    expect(await only()).toEqual(record);
    expect(await rereadSwatch(record)).toBeDefined();

    // one colour of it left: kept. None left: gone, unless the Clear backup still has them
    const rows = swatchMeasurements(swatch(), shot(false, 1, 1).nubs);
    for (const r of rows.slice(1)) Corr.reset(r.key);
    await settled(1, 1);
    Corr.reset(rows[0].key);
    await settled(0, 1);
    // a later Clear replaces that backup
    Corr.setObservedHex(rows[0].key, '#808080');
    expect(await clearSetup()).toBe(true);
    await settled(0, 0);
  }, 60_000);

  it('goes with "Reset print corrections"; a colour entered by hand has none', async () => {
    await apply([shot(false, 1, 1)]);
    await settled(1, 1);
    Corr.clearAll();
    await settled(0, 0);
    Corr.setObservedHex(
      swatchMeasurements(swatch(), shot(false, 1, 1).nubs)[0].key,
      '#808080',
    );
    expect(Corr.count()).toBe(1);
    expect(
      readUserStateFile(await exportUserStateText()).swatchReadings,
    ).toBeUndefined();
  }, 60_000);

  it('makes room before any calibration picture, and takes none from one', () => {
    const card = pictureKey('2026-01-01T00:00:00.000Z', 'block', 1);
    const sw = pictureKey('2026-02-01T00:00:00.000Z', swatchBlock('a', 0), 1);
    expect(pictureOrder([card, sw])).toEqual([sw, card]);
    expect(pictureOrder([card, sw], card)).toEqual([sw, card]);
    expect(pictureOrder([card, sw], sw)).toEqual([sw]);
  });
});
