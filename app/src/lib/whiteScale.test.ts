// One white scale for matching and preview (tracker U.8): predictions, which have white at displayWhiteLevel(), are
// divided by it before they are compared with a model colour or shown.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { afterEach, expect, it } from 'vitest';
import { deltaE00, hexToLab, hexToLin, linToHex } from './color';
import { BUILTIN_SET, quickTable, type FilamentSet } from './filaments';
import { pinOwnerTable } from '../../tests/helpers/ownerTable';
import { shownSeeThrough } from '../hooks/useSeeThrough';
import { PRINT_TOLERANCE_DE, matchLevel as matchWord } from './matchLevel';
import { reachGroups } from './palette';
import {
  DEFAULT_PARAMS,
  recipeLab,
  displayHex,
  fromDisplayLin,
  getMatchLevel,
  optimizeColor,
  predictedLin,
  previewHex,
  resetTable,
  setMatchLevel,
  setTable,
  recipeText,
  toDisplayHex,
  toDisplayLin,
} from './optimizer';
import { displayWhiteLevel, WHITE_LEVEL } from './whiteLevel';

const WHITE = { slots: [5], ratios: [1] };
const dist = (hex: string, r: typeof WHITE) =>
  deltaE00(hexToLab(hex), recipeLab(r));
const withWhite = (hex: string): FilamentSet => ({
  ...BUILTIN_SET,
  id: 'test-white',
  filaments: BUILTIN_SET.filaments.map((f) =>
    f.slot === 5 ? { ...f, hex } : f,
  ),
});

afterEach(() => {
  setMatchLevel(displayWhiteLevel());
  resetTable();
});

it('matches and shows on the level of the one function', () => {
  expect(getMatchLevel()).toBe(displayWhiteLevel());
  expect(displayWhiteLevel()).toBe(WHITE_LEVEL);
});

it('100 % white for a white model is Very close', () => {
  const r = optimizeColor('#FFFFFF');
  expect(recipeText(r.best.recipe)).toBe('White 100%');
  expect(matchWord(r.best.de).label).toBe('Very close');
  expect(dist('#FFFFFF', r.best.recipe)).toBeCloseTo(r.best.de, 9);
  // shown lighter than the unscaled colour the export writes, which is as before
  expect(r.best.previewHex).toBe(displayHex(r.best.recipe));
  expect(previewHex(r.best.recipe)).toBe(
    linToHex(predictedLin(r.best.recipe, 90)),
  );
  expect(hexToLab(r.best.previewHex)[0]).toBeGreaterThan(
    hexToLab(previewHex(r.best.recipe))[0] + 2,
  );
});

it.each(['#F3EBD3', '#E3E5E2'])(
  'a cream or cloudy white (%s) stays distinct from pure white',
  (hex) => {
    setTable(quickTable(withWhite(hex)));
    expect(toDisplayHex(predictedLin(WHITE, 90))).toBe(hex);
    expect(dist('#FFFFFF', WHITE)).toBeGreaterThan(3.3);
    expect(dist(hex, WHITE)).toBeLessThan(0.01);
  },
);

it('the quick and the finished table agree on white within the shortfall of the estimate', () => {
  const finished = displayHex(WHITE);
  setTable(quickTable(BUILTIN_SET));
  const quick = displayHex(WHITE);
  const hex = BUILTIN_SET.filaments[4].hex.toUpperCase();
  expect(quick).toBe(hex);
  // the estimate's white wall is about 0.80 against the level 0.85
  expect(deltaE00(hexToLab(quick), hexToLab(finished))).toBeLessThan(3.3);
});

it('a picked colour comes back as picked', () => {
  for (const hex of ['#FFFFFF', '#808080', '#101010', '#C08060', '#3050A0'])
    expect(toDisplayHex(fromDisplayLin(hexToLin(hex)))).toBe(hex);
});

it('a see-through colour is scaled over a background, not when backlit', () => {
  const c = { lin: hexToLin('#808080'), hex: '#808080' };
  expect(shownSeeThrough(c, 'backlit')).toEqual(c);
  for (const bg of [undefined, 'white', 'black', 'scene'] as const)
    expect(shownSeeThrough(c, bg).hex).toBe(toDisplayHex(c.lin));
  expect(shownSeeThrough(c, 'white').hex).not.toBe(c.hex);
});

it('every face angle the viewer paints is on the display scale', () => {
  for (const a of [10, 20, 30, 60, 90]) {
    const shown = toDisplayLin(predictedLin(WHITE, a));
    predictedLin(WHITE, a).forEach((v, i) =>
      expect(shown[i]).toBeCloseTo(Math.min(1, v / displayWhiteLevel()), 12),
    );
  }
});

it('marks a colour out of reach only when no allowed mix is within the print tolerance', () => {
  const group = (target: string) => ({
    id: 1,
    members: [1],
    target,
    area: 1,
    locked: false,
    custom: false,
  });
  const white = reachGroups([group('#FFFFFF')])[1];
  expect(matchWord(white).label).toBe('Very close');
  expect(white).toBeLessThan(PRINT_TOLERANCE_DE);
  expect(reachGroups([group('#00FF00')])[1]).toBeGreaterThan(
    PRINT_TOLERANCE_DE,
  );
  // never farther than the mix matching picks
  for (const t of ['#FFFFFF', '#C08060', '#3050A0'])
    expect(reachGroups([group(t)])[1]).toBeLessThanOrEqual(
      optimizeColor(t, { simplicityPenalty: 0 }).best.de + 1e-9,
    );
});

// the values of golden.default.json before this change, on its table (kept last: the pin replaces the default table)
it('level 1 reproduces the unscaled picks exactly', () => {
  pinOwnerTable();
  setMatchLevel(1);
  const picks = (t: string) =>
    optimizeColor(t, DEFAULT_PARAMS)
      .alternatives.slice(0, 2)
      .map((a) => [
        recipeText(a.recipe),
        Math.round(a.cost * 1e6) / 1e6,
        a.previewHex,
      ]);
  expect(picks('#F8F8F8')).toEqual([
    ['White 100%', 3.960299, '#EBEFEB'],
    ['Cyan 15% · White 85%', 16.879298, '#B4E3EC'],
  ]);
  expect(picks('#808080')).toEqual([
    ['Black 15% · White 85%', 9.604801, '#75798A'],
    ['Black 20% · White 80%', 11.496134, '#697284'],
  ]);
  expect(picks('#604020')).toEqual([
    ['Cyan 25% · Magenta 40% · Yellow 35%', 14.697369, '#80634C'],
    ['Cyan 30% · Magenta 45% · Yellow 25%', 14.767637, '#765F52'],
  ]);
});
