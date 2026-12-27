// The card pictures of a setup file (pictureFile.ts): the small copy of the calibrations in use, and a loading
// that a picture problem never stops.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import { base, plan, shoot } from '../../../tests/helpers/cardPictureScene';
import { setupFingerprint } from '../userState/fileStatus';
import { emptyUserState, parseUserState } from '../userState/schema';
import type { CalibrationRecord, UserState } from '../userState/schema';
import { KEYS } from '../state/storage';
import { loadPictures, savedPictures } from './pictureFile';
import {
  encodePicture,
  pictureKey,
  pxPerMm,
  readPicture,
  type PictureRecord,
  type StoredPicture,
} from './photos';
import type { ReadingsBlock } from './readings';
import {
  PICTURE_PX_PER_MM,
  shrinkPicture,
  type SmallPictureRecord,
} from './smallPicture';

const { stores } = installFakeIdb();
const at = '2026-12-01T12:00:00.000Z';
const b = base({ width: 2400, height: 700, size: 0.875 });
let full: PictureRecord;
beforeAll(async () => {
  full = await encodePicture(
    {
      image: shoot(b, false, 1, 1),
      corners: b.corners,
      paper: { x: 30, y: 30 },
    },
    plan,
  );
});

const block = (id: string, fittedAt: string): ReadingsBlock =>
  ({
    schema: 1,
    id,
    fittedAt,
    printer: 'p',
    angle: 90,
    card: {},
    fit: {},
    scale: {},
    process: {},
    options: {},
    start: { mut: [], albedo: [], rback: 1, ri: 1, layer: 1, depth: 1 },
    filaments: [],
    fitted: [],
    readings: [],
    plan,
    shots: [{ photo: 1, corners: b.corners }],
  }) as unknown as ReadingsBlock;
const record = (id: string, fittedAt: string): CalibrationRecord => ({
  id,
  fittedAt,
  printerModel: 'bambu-p3c',
  family: 'v1',
  source: 'calibration',
  filaments: [{ key: 'a', mut: [1, 1, 1], alb: [0.5, 0.5, 0.5] }],
  readings: block(`block-${id}`, fittedAt),
});
/** A newer calibration of the same filament, and the one it replaced. */
const state = (): UserState => ({
  ...emptyUserState(at),
  calibrations: [record('old', '2026-11-01T12:00:00.000Z'), record('new', at)],
});
const key = pictureKey(at, 'block-new', 1);
let kv: Map<string, unknown>;

beforeEach(() => {
  kv = new Map<string, unknown>([
    [KEYS.readings, JSON.stringify({ blocks: [block('block-new', at)] })],
    [key, full],
    [pictureKey('2026-11-01T12:00:00.000Z', 'block-old', 1), full],
  ]);
  stores.set('kv', kv);
});

/** What a file of these pictures gives back when read. */
const viaFile = (s: UserState): UserState =>
  parseUserState(JSON.parse(JSON.stringify(s))).state!;

describe('the card pictures of a setup file', () => {
  it('carries the small copy of the calibrations in use, and only those', async () => {
    const pictures = await savedPictures(state());
    expect(pictures.map((p) => [p.block, p.photo])).toEqual([['block-new', 1]]);
    const w = pictures[0].picture.card;
    const scale = pxPerMm(b.corners, plan) / PICTURE_PX_PER_MM;
    expect(scale).toBeGreaterThan(1.5);
    expect(w.from.width / w.width).toBeCloseTo(scale, 1);
    expect(JSON.stringify(pictures).length).toBeLessThan(0.45e6);
    expect(await savedPictures(state())).toEqual(pictures);
  });

  it('comes back after a load, and a second save passes it through', async () => {
    const s = { ...state(), pictures: await savedPictures(state()) };
    kv.delete(key);
    await loadPictures(viaFile(s).pictures!);
    const back = kv.get(key) as StoredPicture;
    expect(back).toEqual(await shrinkPicture(full, pxPerMm(b.corners, plan)));
    expect((await readPicture(back)).linear).toBe(true);
    expect(await savedPictures(state())).toEqual(s.pictures);
  });

  it('never replaces the full-size picture', async () => {
    await loadPictures(await savedPictures(state()));
    expect(kv.get(key)).toBe(full);
  });

  it('leaves out a damaged or oversized picture and nothing else', async () => {
    const [good] = await savedPictures(state());
    const card = good.picture.card;
    const damaged = (data: string) => ({
      ...good,
      picture: { ...good.picture, card: { ...card, data } },
    });
    for (const bad of [
      damaged(`A${card.data.slice(1)}`),
      damaged('A'.repeat(5e6)),
      { ...good, photo: -1 },
      null,
    ]) {
      const parsed = parseUserState(
        JSON.parse(JSON.stringify({ ...state(), pictures: [bad] })),
      );
      expect(parsed.state!.pictures).toBeUndefined();
      expect(parsed.state!.calibrations).toHaveLength(2);
    }
  });

  it('is not written where its readings are not, or the store is full', async () => {
    const pictures = await savedPictures(state());
    kv.delete(key);
    kv.set(KEYS.readings, '{"blocks":[]}');
    await loadPictures(pictures);
    expect(kv.has(key)).toBe(false);
    kv.set(KEYS.readings, JSON.stringify({ blocks: [block('block-new', at)] }));
    let full = false;
    class Full extends Map<string, unknown> {
      override set(k: string, v: unknown): this {
        if (full) throw new Error('quota');
        return super.set(k, v);
      }
    }
    const store = new Full(kv);
    stores.set('kv', store);
    full = true;
    await expect(loadPictures(pictures)).resolves.toBeUndefined();
    // the readings stay (pictures of replaced calibrations may make room, photos.ts)
    expect(store.get(KEYS.readings)).toBe(kv.get(KEYS.readings));
    expect(store.has(key)).toBe(false);
  });

  it('does not count as a change of the setup', async () => {
    const s = state();
    expect(setupFingerprint({ ...s, pictures: await savedPictures(s) })).toBe(
      setupFingerprint(s),
    );
  });

  it('is not resized where the photo is below the size already', async () => {
    const small = (await shrinkPicture(full, 5)) as SmallPictureRecord;
    expect(small.card.width).toBe(full.card.width);
    expect(small.card.height).toBe(full.card.height);
  });
});
