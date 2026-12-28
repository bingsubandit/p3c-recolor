// U.23 step 1: the app's estimates start a see-through filament from its tint (`APP_TRANSPARENT_INIT`), so a high TD
// no longer gives it one grey absorption. Projects stored before are estimated again; other sets are untouched.
import { describe, expect, it } from 'vitest';
import { hexToLab, linToLab, type Lab, type RGB } from '../../src/lib/color';
import {
  buildSetTable,
  modelFromSet,
  SEE_THROUGH_ESTIMATE,
  type FilamentSet,
  type SetFilament,
} from '../../src/lib/filaments';
import { bakeTable } from '../../src/lib/lightmodel/bake';
import { transparentOptics } from '../../src/lib/lightmodel/v2/transparent';
import { quickOptics } from '../../src/lib/previewOptics';
import * as Sets from '../../src/lib/sets';
import * as Cal from '../../src/lib/calibration/store';
import { estimateAway } from '../../src/lib/userState/estimates';
import { installMemStorage } from '../helpers/memStorage';

installMemStorage();

const HEXES = ['#0086D6', '#EC008C', '#F4EE2A'];
const see = (td?: number): SetFilament[] =>
  HEXES.map((hex, i) => ({
    slot: i + 1,
    name: `See ${i + 1}`,
    hex,
    ...(td ? { td } : {}),
    transparency: { kind: 'tinted' },
  }));
const set = (filaments: SetFilament[]): FilamentSet => ({
  id: 'tint',
  name: 'tint',
  filaments,
});
const solo = HEXES.map((_, i) => ({ comps: [i], ratios: [1] }));
const OPTS = { photons: 2000, workers: 0, specs: solo };
const chroma = ([, a, b]: Lab) => Math.hypot(a, b);
const hueGap = (x: Lab, y: Lab) => {
  const d = Math.atan2(x[2], x[1]) - Math.atan2(y[2], y[1]);
  return (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI;
};
/** The solid-wall colours of the filaments alone: the optics, without the hollow part of the app's table. */
const walls = async (s: FilamentSet, init?: 'B') => {
  const model = init
    ? modelFromSet(s, { photons: 2000, transparentInit: init })
    : (await buildSetTable(s, OPTS)).model;
  const table = await bakeTable(model, {
    specs: solo,
    photons: 2000,
    engine90: { photons: 2000 },
    seed: 7,
    workers: 0,
  });
  return table.recipes.map((r) => linToLab(r.lin[0] as RGB));
};

describe('see-through filaments in the app estimates', () => {
  it('a tinted filament with TD 100 keeps its hue and more chroma than one grey absorption gives', async () => {
    const s = set(see(100));
    const now = await walls(s);
    const before = await walls(s, 'B');
    HEXES.forEach((hex, i) => {
      expect(hueGap(now[i], hexToLab(hex))).toBeLessThan(30);
      expect(chroma(now[i])).toBeGreaterThan(chroma(before[i]));
    });
    const sum = (l: Lab[]) => l.reduce((x, c) => x + chroma(c), 0);
    expect(sum(now)).toBeGreaterThan(1.5 * sum(before));
  });

  it('every app caller composes the optics of the tint itself, with TD 100 as with none', async () => {
    const own = HEXES.map((hex) => {
      const { mut, alb } = transparentOptics({ kind: 'tinted' }, hex);
      return { mut, alb };
    });
    for (const td of [100, undefined]) {
      const s = set(see(td));
      expect(Sets.composeModel(s).filaments).toEqual(own);
      expect(quickOptics(s).filaments).toEqual(own);
      expect((await estimateAway(s, { seed: 7 })).filaments).toEqual(own);
      expect((await buildSetTable(s, OPTS)).model.filaments).toEqual(own);
    }
    expect(await walls(set(see(100)))).toEqual(await walls(set(see())));
  });
});

describe('the stored-estimate key', () => {
  const plain = set(see(100).map(({ transparency: _t, ...f }) => f));

  it('names the start only for a set with a see-through filament', () => {
    expect(Object.keys(JSON.parse(Sets.estimateKey(plain)))).toEqual([
      'spec',
      'shared',
      'mix',
      'f',
    ]);
    expect(JSON.parse(Sets.estimateKey(set(see(100)))).see).toBe(
      SEE_THROUGH_ESTIMATE,
    );
  });

  it('a table stored under the old key is estimated again, once', async () => {
    Sets.configureEstimate({ options: { photons: 200, workers: 0 } });
    await Sets.saveSet({ ...set(see(100)), id: 'set-tint' });
    expect(await Sets.finishEstimate()).toBe('finished');
    const key = Sets.SET_CAL_PREFIX + 'set-tint';
    const stored = JSON.parse((await Cal.storedText(key))!);
    const { see: _see, ...old } = JSON.parse(stored.meta.estimateKey);
    stored.meta.estimateKey = JSON.stringify(old);
    await Cal.storeSlotText(key, JSON.stringify(stored));
    await Sets.selectSet('cmykw-generic');
    await Sets.selectSet('set-tint');
    expect(Sets.getEstimateState()).not.toBe('finished');
    expect(await Sets.finishEstimate()).toBe('finished');
    expect(JSON.parse(Cal.currentCalibration()!.meta.estimateKey!).see).toBe(
      SEE_THROUGH_ESTIMATE,
    );
    await Sets.resetSetupForTests();
  });
});
