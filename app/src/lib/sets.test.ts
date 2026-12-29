import JSZip from 'jszip';
// these tests are about the old built-in spools: their set and its shipped table
import { legacySet } from './defaultSets';
import '../../tests/helpers/oldTable';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_SET,
  PRESETS,
  abbreviations,
  filamentRoles,
  hasOpaqueDark,
  opaqueDarkSlot,
  modelFromSet,
  muPrior,
  photonsForTime,
  quickTable,
  setRoles,
  validateSet,
  estimateBakeSeconds,
  estimateTableSeconds,
  ESTIMATE_COLD_BAKES,
  ESTIMATE_COLD_BAKE_RECIPES,
  ESTIMATE_ENGINE_CPU_S,
  MAX_COMPONENTS,
  type FilamentSet,
} from './filaments';
import { bakeRecipes } from './lightmodel/bakeCore';
import { enumerateRecipes, planRecipes, predict } from './lightmodel/model';
import { buildCalibrationPrint, planCalibration } from './calibration/print';
import {
  defaultTable,
  getRoles,
  optimizeColor,
  recipeText,
  slotLabel,
  slotName,
  predictedLin,
  candidateRecipes,
  recipeFeasible,
  assignmentFor,
} from './optimizer';
import { P3C_PROFILE, parseTemplate3mf, profileFromTemplate } from './printers';
import * as Sets from './sets';
import * as Cal from './calibration/store';
import { buildStripFromPlan, planStrip } from './strip';
import { syntheticTemplate } from '../../tests/templateHelper';
import type { Recipe } from './types';
import { installMemStorage } from '../../tests/helpers/memStorage';

const preset = (id: string): FilamentSet => {
  const s = PRESETS.find((p) => p.id === id)!;
  return JSON.parse(JSON.stringify({ ...s, id: 'test-' + id })) as FilamentSet;
};
const mem = installMemStorage();

afterEach(async () => {
  mem.clear(); // includes the filament library
  await Sets.resetSetupForTests({ old: true });
});

describe('recipe enumeration for any filament count', () => {
  it('is identical to the 5% grid for 5 filaments', () => {
    const p = planRecipes(5);
    expect(p.count).toBe(1905);
    expect(p.specs).toEqual(enumerateRecipes(5));
    expect(p.coarsened).toBe(false);
  });
  it('counts 3 (CMY), 4 and 7 filaments and stays under the cap', () => {
    expect(planRecipes(3).count).toBe(3 + 3 * 19 + 171);
    expect(planRecipes(4).count).toBe(4 + 6 * 19 + 4 * 171);
    const p7 = planRecipes(7);
    expect(p7.tripleStep).toBe(10);
    expect(p7.count).toBe(7 + 21 * 19 + 35 * 36);
    expect(p7.count).toBeLessThanOrEqual(4000);
    expect(planRecipes(12).count).toBeLessThanOrEqual(4000);
    expect(planRecipes(12).coarsened).toBe(true);
  });
  it('respects the mix limit and tiny sets', () => {
    const p = planRecipes(5, 2);
    expect(p.specs.every((s) => s.comps.length <= 2)).toBe(true);
    expect(p.count).toBe(5 + 190);
    expect(planRecipes(1).specs).toEqual([{ comps: [0], ratios: [1] }]);
    expect(planRecipes(2, 3).count).toBe(2 + 19);
    expect(planRecipes(5, 1).count).toBe(5);
  });
  it('every triple sums to 1 with ascending components', () => {
    for (const s of planRecipes(8).specs) {
      expect(s.ratios.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
      expect([...s.comps].sort((a, b) => a - b)).toEqual(s.comps);
    }
  });
});

describe('roles from colours', () => {
  it('the built-in set is C, M, Y coloured, K dark, W white', () => {
    const r = filamentRoles(BUILTIN_SET.filaments);
    expect(r.map((x) => x.dark)).toEqual([false, false, false, true, false]);
    expect(r.map((x) => x.white)).toEqual([false, false, false, false, true]);
    expect(setRoles(BUILTIN_SET)).toEqual({ dark: [4], white: 5 });
    expect(getRoles()).toEqual({ dark: [4], white: 5 });
    expect(r[3].isDarkest && r[4].isLightest).toBe(true);
  });
  it('CMY has neither a white nor a dark filament', () => {
    expect(setRoles(preset('cmy'))).toEqual({ dark: [] });
  });
  it('RGB+W: white is the lightest low-chroma filament, no black', () => {
    expect(setRoles(preset('rgbw'))).toEqual({ dark: [], white: 4 });
  });
  it('the opaque dark filament is a direct property check; an old opaqueDark field is ignored', () => {
    expect(opaqueDarkSlot(BUILTIN_SET)).toBe(4);
    expect(hasOpaqueDark(preset('rgbw').filaments)).toBe(false);
    const s = preset('rgbw');
    (s.filaments[2] as unknown as Record<string, unknown>).opaqueDark = true;
    expect(setRoles(s).dark).toEqual([]);
    const k = preset('cmykw-extra');
    (k.filaments[3] as unknown as Record<string, unknown>).opaqueDark = false;
    expect(setRoles(k).dark).toEqual([4]);
  });
  it('a single filament has no lightest/darkest', () => {
    const r = filamentRoles([{ slot: 1, name: 'x', hex: '#000000' }]);
    expect(r[0].isDarkest).toBe(false);
  });
  it('abbreviations are unique', () => {
    expect(
      abbreviations([
        { slot: 1, name: 'Red', hex: '#f00' },
        { slot: 2, name: 'Rose', hex: '#f00' },
        { slot: 3, name: '', hex: '#f00' },
        { slot: 4, name: 'x', hex: '#f00', abbr: 'R' },
      ]),
    ).toEqual(['Re', 'Ro', '3', 'R']);
  });
  it('validates sets against the printer slots', () => {
    expect(validateSet(preset('cmy'), 5)).toEqual([]);
    expect(validateSet(preset('cmykw-extra'), 5)[0]).toMatch(/do not fit/);
    const bad: FilamentSet = {
      id: 'b',
      name: 'b',
      filaments: [{ slot: 1, name: ' ', hex: 'red', td: -1 }],
    };
    expect(validateSet(bad)).toHaveLength(3);
    expect(validateSet({ ...bad, filaments: [] })).toEqual([
      'Add at least one filament.',
    ]);
  });
});

describe('default optics and tables', () => {
  it('derives the extinction prior from hex and TD (default 2.5 mm)', () => {
    expect(muPrior('#ffffff', 5)).toBeCloseTo(10.06, 2);
    expect(muPrior('#0086d6', undefined)).toBeCloseTo(4.55, 2);
    expect(muPrior('#0d110e', 0.7)).toBeCloseTo(20, 9); // dark floor 14/TD
    expect(muPrior('#ec008c', undefined)).toBeCloseTo(5.81, 2);
    expect(muPrior('#f4ee2a', undefined)).toBeCloseTo(6.88, 2);
    expect(muPrior('#ffffff', 100)).toBeCloseTo(0.14, 9); // clear guard 14/TD
    expect(muPrior('#ffffff', 1e-9)).toBeLessThanOrEqual(250);
  });
  it('inverts the albedo so a solo wall matches the hex (v1 option)', () => {
    const set = preset('cmy');
    set.filaments[0].td = 4;
    const m = modelFromSet(set, { kernel: 'v1', photons: 1500 });
    expect(m.filaments[0].mut[1]).toBeCloseTo(muPrior('#0086D6', 4), 9);
    expect(m.dark).toEqual([]);
    for (let i = 0; i < 3; i++) {
      const lin = predict(m, [i], [1], 90, 1500, 7);
      for (let c = 0; c < 3; c++) {
        const miss = lin[c] - m.measuredBase![i][c];
        // a channel whose albedo is clamped at 1 cannot reach a bright target through the generic
        // (conservative) back reflector; it may only fall short, never overshoot
        if (m.filaments[i].alb[c] < 0.999)
          expect(Math.abs(miss)).toBeLessThan(0.01);
        else expect(miss).toBeLessThan(0.01);
      }
    }
  });
  it('inverts on the engine by default: the 90 degree entry of a solo wall matches the hex (S1)', () => {
    const set = preset('cmy');
    set.filaments[0].td = 4;
    const m = modelFromSet(set);
    expect(m.filaments[0].mut[1]).toBeCloseTo(muPrior('#0086D6', 4), 9);
    const solos = bakeRecipes(
      m,
      [0, 1, 2].map((i) => ({ comps: [i], ratios: [1] })),
      { photons: 1000, angles: [90], seed: 7, engine90: { mcTarget: 1.1 } },
    );
    solos.forEach((r, i) => {
      for (let c = 0; c < 3; c++) {
        const miss = r.lin![0][c] - m.measuredBase![i][c];
        // the inversion and the entry plan their photons separately (pilot at different albedos): inside the noise
        if (m.filaments[i].alb[c] < 0.999)
          expect(Math.abs(miss)).toBeLessThan(0.01);
        else expect(miss).toBeLessThan(0.01);
      }
    });
  });
  it('keeps given optics', () => {
    const set = preset('cmy');
    set.filaments[1].optics = { mut: [1, 2, 3], alb: [0.5, 0.6, 0.7] };
    const m = modelFromSet(set, { photons: 500, iters: 4 });
    expect(m.filaments[1].mut).toEqual([1, 2, 3]);
    expect(m.filaments[1].alb).toEqual([0.5, 0.6, 0.7]);
  });
  it('estimates bake effort', () => {
    expect(estimateBakeSeconds(1905, 4000, 4)).toBeGreaterThan(80);
    expect(photonsForTime(1905, 4)).toBeGreaterThanOrEqual(3500);
    expect(photonsForTime(231, 4)).toBe(6000);
    expect(photonsForTime(100000, 1)).toBe(2000);
  });
  it('the estimate hint is calibrated on the measured cold bakes (S1): within 30 % of each, the reference table has 1905 recipes', () => {
    expect(planRecipes(5, MAX_COMPONENTS).count).toBe(
      ESTIMATE_COLD_BAKE_RECIPES,
    );
    for (const m of ESTIMATE_COLD_BAKES) {
      const t = estimateTableSeconds(ESTIMATE_COLD_BAKE_RECIPES, m.workers);
      expect(
        Math.abs(t / m.seconds - 1),
        `${m.cores} cores ${m.workers} workers`,
      ).toBeLessThan(0.3);
    }
    // more workers are faster, the cost grows with the recipes, and nothing else enters (not the photons of the rule)
    expect(estimateTableSeconds(1905, 4)).toBeLessThan(
      estimateTableSeconds(1905, 2),
    );
    expect(estimateTableSeconds(100, 2)).toBeLessThan(
      estimateTableSeconds(1905, 2),
    );
    expect(ESTIMATE_ENGINE_CPU_S).toBeGreaterThan(0);
  });
  it('the quick table covers the plan and carries labels and roles', () => {
    const set = preset('rgbw');
    const t = quickTable(set);
    expect(t.recipes).toHaveLength(planRecipes(4).count);
    expect(t.uncalibrated).toBe(true);
    expect(t.roles).toEqual({ dark: [], white: 4 });
    expect(t.filaments.map((f) => f.abbr)).toEqual(['R', 'G', 'B', 'W']);
  });
});

describe('switching filament sets', () => {
  it('CMY: quick table, labels, optimizer, then back to the default untouched', async () => {
    await Sets.saveSet(preset('cmy'));
    expect(Sets.activeSet().filaments).toHaveLength(3);
    expect(Sets.isQuickTable()).toBe(true);
    expect(slotLabel(2)).toBe('M');
    expect(slotName(3)).toBe('Yellow');
    const r = optimizeColor('#E0302F');
    expect(r.best.recipe.slots.every((s) => s <= 3)).toBe(true);
    expect(recipeText({ slots: [1, 3], ratios: [0.5, 0.5] })).toBe(
      'Cyan 50% · Yellow 50%',
    );
    // no dark/white filament: nothing is restricted by the black rules; only the minimum sub-layer
    // (12% at 0.2 mm) removes the recipes with a 5% or 10% component
    expect(candidateRecipes().length).toBe(
      enumerateRecipes(3).filter((r) =>
        recipeFeasible({ slots: r.comps.map((c) => c + 1), ratios: r.ratios }),
      ).length,
    );
    await Sets.selectSet('cmykw');
    expect(getRoles()).toEqual({ dark: [4], white: 5 });
    expect(slotLabel(4)).toBe('K');
    expect(predictedLin({ slots: [4], ratios: [1] }, 90)).toEqual(
      predictedLin({ slots: [4], ratios: [1] }, 90),
    );
    expect(Sets.activeSet()).toEqual({ ...legacySet() });
  });
  it('the BUILTIN_SET object is not saved over; copies are edited, and deleting one falls back', async () => {
    await expect(Sets.saveSet(BUILTIN_SET)).rejects.toThrow(/built-in/);
    const c = await Sets.copySet(BUILTIN_SET);
    expect(Sets.activeSet().id).toBe(c.id);
    expect(Sets.activeSet().filaments).toHaveLength(5);
    expect(Sets.activeSet().name).toMatch(/copy/);
    expect(slotLabel(5)).toBe('W');
    await Sets.deleteSet(c.id);
    expect(Sets.activeSet()).toEqual(legacySet());
    await Sets.selectSet('nope'); // no-op
    expect(Sets.activeSet()).toEqual(legacySet());
  });
  it('a calibrated custom set keeps its table across renames but loses it when colours change', async () => {
    const set = preset('cmy');
    await Sets.saveSet(set);
    const Cal = await import('./calibration/store');
    await Cal.applyCalibration({
      model: Cal.currentModel(),
      table: quickTable(set),
      meta: { fittedAt: 'x' },
    });
    expect(Sets.isQuickTable()).toBe(false);
    await Sets.saveSet({ ...set, name: 'renamed' });
    expect(Sets.isQuickTable()).toBe(false);
    const edited = {
      ...set,
      filaments: set.filaments.map((f, i) =>
        i === 0 ? { ...f, hex: '#0000FF' } : f,
      ),
    };
    await Sets.saveSet(edited);
    expect(Sets.isQuickTable()).toBe(true);
  });
  it('setup export/import round-trips and rejects junk', async () => {
    await Sets.saveSet(preset('rgbw'));
    const json = Sets.exportSetup();
    await Sets.deleteSet(Sets.activeSet().id);
    expect(Sets.allSets()).toHaveLength(1);
    // the file holds the old set too: it replaces the one here
    expect(Sets.importSetup(json)).toEqual({ printers: 0, sets: 2 });
    expect(Sets.allSets()).toHaveLength(2);
    expect(() => Sets.importSetup('{')).toThrow(/JSON/);
    expect(() => Sets.importSetup('{"kind":"x"}')).toThrow(/setup/);
    expect(() =>
      Sets.importSetup('{"kind":"setup","sets":[{"name":1}]}'),
    ).toThrow(/filament set/);
    expect(() =>
      Sets.importSetup(
        '{"kind":"setup","sets":[{"name":"a","filaments":[1]}]}',
      ),
    ).toThrow(/filament entry/);
    expect(() =>
      Sets.importSetup('{"kind":"setup","printers":[{"name":"a"}]}'),
    ).toThrow(/printer profile/);
  });
});

describe('calibration plate for any set', () => {
  it('CMY: solos and pairs, no references, two rows', async () => {
    await Sets.saveSet(preset('cmy'));
    const p = planCalibration();
    expect(p.rows).toBe(2);
    expect(
      p.refs.every((r) => r.black === undefined && r.white === undefined),
    ).toBe(true);
    const solos = p.nubs.filter((n) => n.recipe.slots.length === 1);
    expect(solos).toHaveLength(3);
    expect(p.nubs.filter((n) => n.recipe.slots.length === 2)).toHaveLength(6);
    expect(p.endMarkers).toBe(true);
    const out = await buildCalibrationPrint(p);
    expect(out.bytes.length).toBeGreaterThan(1000);
  });
  it('4 filaments with white: white references, mixes with white', async () => {
    await Sets.saveSet(preset('rgbw'));
    const p = planCalibration();
    expect(p.nubs[0].kind).toBe('recipe'); // no black reference
    expect(
      p.refs.every((r) => r.white !== undefined && r.black === undefined),
    ).toBe(true);
    expect(p.nubs.filter((n) => n.kind === 'white')).toHaveLength(p.rows);
    expect(p.nubs.some((n) => n.recipe.slots.join() === '1,4')).toBe(true);
  });
  it('7 filaments: dark + white references, black mixes, more rows up to the cap', async () => {
    const s7: FilamentSet = {
      ...preset('cmykw-extra'),
      filaments: [...preset('cmykw-extra').filaments],
    };
    await Sets.saveSet(s7);
    const p = planCalibration();
    expect(p.rows).toBeLessThanOrEqual(4);
    expect(p.rows).toBeGreaterThanOrEqual(3);
    expect(
      p.refs.every((r) => r.black !== undefined && r.white !== undefined),
    ).toBe(true);
    expect(p.nubs.filter((n) => n.role === 'black-mix')).toHaveLength(4);
    expect(Math.max(...p.rowLens)).toBeLessThanOrEqual(13);
    const slots = new Set(p.nubs.flatMap((n) => n.recipe.slots));
    expect([...slots].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const legend = (
      await import('./calibration/print')
    ).calibrationLegendMarkdown(p);
    expect(legend).toMatch(/row 3/);
    expect(legend).toMatch(/Orange/);
    const q = planCalibration(undefined, { quick: true });
    expect(q.nubs.filter((n) => n.role === 'solo')).toHaveLength(5);
    const nb = planCalibration(undefined, { blackRef: false });
    expect(nb.refs.every((r) => r.black === undefined)).toBe(true);
    expect(nb.nubs.some((n) => n.recipe.slots.join() === '4')).toBe(true);
  });
  it('truncates huge sets to the plate', async () => {
    const big: FilamentSet = {
      id: 'big',
      name: 'big',
      filaments: Array.from({ length: 9 }, (_, i) => ({
        slot: i + 1,
        name: 'F' + i,
        hex: '#' + (i * 28).toString(16).padStart(2, '0').repeat(3),
      })),
    };
    await Sets.saveSet(big);
    const p = planCalibration();
    expect(p.rows).toBe(4);
    expect(p.nubs.length).toBeLessThanOrEqual(4 * 13);
  });
  it('keeps working on the default set', () => {
    expect(planCalibration().nubs).toHaveLength(26);
    expect(
      planCalibration([1, 2, 3]).nubs.every((n) =>
        n.recipe.slots.every((s) => s <= 3),
      ),
    ).toBe(true);
  });
});

// ---- printer templates ----------------------------------------------------------------------------

describe('printer templates', () => {
  it('parses an uploaded empty project', async () => {
    const t = await parseTemplate3mf(
      await syntheticTemplate(4, 'Mine 0.4 nozzle'),
    );
    expect(t.info).toMatchObject({
      printerName: 'Mine 0.4 nozzle',
      inherits: 'Bambu Lab A1 0.4 nozzle',
      filamentCount: 4,
      application: 'BambuStudio-02.01.00.59',
      supportsMixed: true,
    });
    expect(t.template.filamentSettings.map((f) => f.file)).toEqual([
      'Metadata/filament_settings_1.config',
      'Metadata/filament_settings_2.config',
    ]);
    const p = profileFromTemplate('x', t);
    expect(p.physicalSlots).toBe(4);
    expect(profileFromTemplate('x', t, 0).physicalSlots).toBe(1);
  });
  it('falls back to the slice_info version and rejects bad uploads', async () => {
    const z = new JSZip();
    const settings = {
      filament_colour: ['#fff'],
      printer_model: 'Bambu Lab X1 Carbon',
    };
    z.file('Metadata/project_settings.config', JSON.stringify(settings));
    z.file(
      'Metadata/slice_info.config',
      '<header_item key="X-BBL-Client-Version" value="01.10.00.00"/>',
    );
    const t = await parseTemplate3mf(
      await z.generateAsync({ type: 'uint8array' }),
    );
    expect(t.info.application).toBe('BambuStudio-01.10.00.00');
    expect(t.info.printerName).toBe('Bambu Lab X1 Carbon');
    expect(t.info.supportsMixed).toBe(false);
    const bare = new JSZip();
    bare.file(
      'Metadata/project_settings.config',
      JSON.stringify({ filament_colour: ['#fff'] }),
    );
    const b = await parseTemplate3mf(
      await bare.generateAsync({ type: 'uint8array' }),
    );
    expect(b.template.sliceInfo).toMatch(/X-BBL-Client-Version/);
    expect(b.info.application).toBe('BambuStudio-02.09.02.62');
    await expect(parseTemplate3mf(new Uint8Array([1, 2, 3]))).rejects.toThrow(
      /zip/,
    );
    const e = new JSZip();
    e.file('x', 'y');
    await expect(
      parseTemplate3mf(await e.generateAsync({ type: 'uint8array' })),
    ).rejects.toThrow(/project_settings/);
    const j = new JSZip();
    j.file('Metadata/project_settings.config', 'nope');
    await expect(
      parseTemplate3mf(await j.generateAsync({ type: 'uint8array' })),
    ).rejects.toThrow(/JSON/);
    const f = new JSZip();
    f.file('Metadata/project_settings.config', '{}');
    await expect(
      parseTemplate3mf(await f.generateAsync({ type: 'uint8array' })),
    ).rejects.toThrow(/no filaments/);
  });
});

// ---- end to end -----------------------------------------------------------------------------------

async function settingsOf(bytes: Uint8Array) {
  const z = await JSZip.loadAsync(bytes);
  return {
    z,
    s: JSON.parse(
      await z.file('Metadata/project_settings.config')!.async('string'),
    ) as Record<string, string[]>,
  };
}
const MIXES: Recipe[] = [
  { slots: [1, 2], ratios: [0.5, 0.5] },
  { slots: [1, 2, 3], ratios: [0.4, 0.3, 0.3] },
  { slots: [3], ratios: [1] },
  { slots: [1, 2], ratios: [0.5, 0.5] },
];

describe('end to end with other sets', () => {
  it('CMY on the P3C: bake (low photons) -> optimize -> export -> reload', async () => {
    const set = preset('cmy');
    await Sets.saveSet(set);
    const built = await Sets.rebuildActiveTable({ photons: 300, workers: 0 });
    expect(built.plan.count).toBe(231);
    expect(built.table.uncalibrated).toBe(true);
    expect(Sets.isQuickTable()).toBe(false);
    const best = optimizeColor('#EE3A8C').best;
    expect(best.recipe.slots.every((s) => s <= 3)).toBe(true);
    // a plate with mixes through the textured exporter
    const plan = planStrip(MIXES.map((r, i) => assignmentFor(i + 1, r)));
    const out = await buildStripFromPlan(plan);
    const { s } = await settingsOf(out.bytes);
    const N = s.filament_colour.length;
    expect(N).toBe(5 + 2); // 5 physical slots + the C+M and C+M+Y mixed slots
    expect(s.filament_mixed_components.slice(5)).toEqual(['1,2', '1,2,3']);
    expect(s.filament_is_mixed.slice(0, 5)).toEqual(['0', '0', '0', '0', '0']);
    expect(s.filament_colour.slice(0, 3)).toEqual([
      '#0086D6',
      '#EC008C',
      '#F4EE2A',
    ]);
  });
  it('RGB+W end to end with the quick table and a 4-slot generic printer', async () => {
    const t = await parseTemplate3mf(
      await syntheticTemplate(4, 'Mine 0.4 nozzle'),
    );
    const printer = profileFromTemplate('gen', t);
    await Sets.addPrinter(printer);
    await Sets.saveSet(preset('rgbw'));
    expect(Sets.setupProblems()).toEqual([]);
    const best = optimizeColor('#E4E4E4').best;
    expect(best.recipe.slots).toContain(4); // grey needs the white
    const recipes: Recipe[] = [
      { slots: [1, 4], ratios: [0.5, 0.5] },
      { slots: [1, 2, 3], ratios: [0.4, 0.3, 0.3] },
      { slots: [2, 4], ratios: [0.25, 0.75] },
    ];
    const plan = planStrip(recipes.map((r, i) => assignmentFor(i + 1, r)));
    const out = await buildStripFromPlan(plan);
    const { z, s } = await settingsOf(out.bytes);
    const mixedNubs = plan.nubs.filter((n) => n.recipe.slots.length > 1).length;
    const N = s.filament_colour.length;
    expect(N).toBeGreaterThanOrEqual(4 + mixedNubs);
    expect(s.printer_settings_id).toBe('Mine 0.4 nozzle');
    for (const k of [
      'filament_is_mixed',
      'filament_type',
      'filament_settings_id',
      'filament_multi_colour',
    ])
      expect(s[k]).toHaveLength(N);
    expect(s.nozzle_temperature).toHaveLength(2 * N);
    expect(s.flush_volumes_matrix).toHaveLength(N * N);
    expect(s.filament_colour.slice(0, 4)).toEqual([
      '#D32F2F',
      '#2E9E4F',
      '#1F4FBF',
      '#FFFFFF',
    ]);
    // mixed slots start right after the 4 physical slots
    const comps = s.filament_mixed_components;
    expect(comps.slice(0, 4)).toEqual(['', '', '', '']);
    expect(comps.slice(4).every((c) => c.includes(','))).toBe(true);
    expect(s.filament_mixed_sublayer_ratios[4]).toMatch(/^\d\.\d{4},\d\.\d{4}/);
    expect(
      await z.file('Metadata/filament_settings_1.config')!.async('string'),
    ).toBe('{"name":"mine 1"}');
    const model = await z.file('3D/3dmodel.model')!.async('string');
    expect(model).toContain('BambuStudio-02.01.00.59');
    // slots in the painted mesh reference the generic numbering
    expect(
      plan.nubs
        .filter((n) => n.recipe.slots.length > 1)
        .every((n) => n.slot > 4),
    ).toBe(true);
    // a larger set than the project was saved with gets a slot per filament
    await Sets.saveSet(preset('cmykw-extra'));
    expect(Sets.activePrinter().physicalSlots).toBe(7);
    expect(Sets.setupProblems()).toEqual([]);
  });
  it('a template without mixed-filament keys still gets them', async () => {
    const z = new JSZip();
    z.file(
      'Metadata/project_settings.config',
      JSON.stringify({
        filament_colour: ['#111111', '#222222'],
        filament_type: ['PLA', 'PLA'],
        printable_area: ['0x0', '1x0', '1x1', '0x1'],
      }),
    );
    const t = await parseTemplate3mf(
      await z.generateAsync({ type: 'uint8array' }),
    );
    await Sets.addPrinter(profileFromTemplate('min', t));
    await Sets.saveSet({
      id: 'two',
      name: 'two',
      filaments: [
        { slot: 1, name: 'A', hex: '#FF0000' },
        { slot: 2, name: 'B', hex: '#0000FF' },
      ],
    });
    const plan = planStrip([
      assignmentFor(1, { slots: [1, 2], ratios: [0.5, 0.5] }),
    ]);
    const { s } = await settingsOf((await buildStripFromPlan(plan)).bytes);
    expect(s.filament_is_mixed.slice(0, 2)).toEqual(['0', '0']);
    expect(s.filament_is_mixed[2]).toBe('1');
    expect(s.filament_mixed_components[2]).toBe('1,2');
    expect(s.printable_area).toHaveLength(4); // printer-level arrays are not per-filament
    expect(s.filament_type.length).toBe(s.filament_colour.length);
  });
});

describe('default stays the default', () => {
  it('uses the shipped table and the P3C profile', () => {
    expect(Sets.activePrinter()).toBe(P3C_PROFILE);
    expect(Sets.setupProblems()).toEqual([]);
    expect(defaultTable.filaments).toHaveLength(5);
  });
});

describe('filament material and see-through kind in the stored setup', () => {
  const stored = (filaments: unknown[]) =>
    JSON.stringify({
      printers: [],
      sets: [{ id: 's1', name: 'Mine', filaments }],
      printerId: 'bambu-p3c',
      setId: 's1',
    });

  it('an older stored set without material or transparency loads and behaves as before', async () => {
    mem.set(
      Sets.SETUP_KEY,
      stored([
        { name: 'A', hex: '#ff0000', td: 2 },
        { name: 'B', hex: '#0000ff' },
      ]),
    );
    await Sets.restoreSetup();
    const fs = Sets.activeSet().filaments;
    expect(fs).toHaveLength(2);
    expect(fs[0].material).toBeUndefined();
    expect(fs[0].transparency).toBeUndefined();
    expect(fs[0]).toMatchObject({ name: 'A', hex: '#ff0000', td: 2, slot: 1 });
    expect(Sets.setupProblems()).toEqual([]);
  });

  it('keeps a stored material and transparency, drops bad ones', async () => {
    mem.set(
      Sets.SETUP_KEY,
      stored([
        {
          name: 'A',
          hex: '#ff0000',
          material: 'PETG',
          transparency: { kind: 'tinted', attenuationMm: 1.5 },
        },
        {
          name: 'B',
          hex: '#0000ff',
          material: '',
          transparency: { kind: 'glass', attenuationMm: -1 },
        },
      ]),
    );
    await Sets.restoreSetup();
    const fs = Sets.activeSet().filaments;
    expect(fs[0].material).toBe('PETG');
    expect(fs[0].transparency).toEqual({ kind: 'tinted', attenuationMm: 1.5 });
    expect(fs[1].material).toBeUndefined();
    expect(fs[1].transparency).toBeUndefined();
  });

  it('reads a stored colourless filament marked tinted as clear, a coloured one as tinted', async () => {
    mem.set(
      Sets.SETUP_KEY,
      stored([
        {
          name: 'A',
          hex: '#e4e7e5',
          transparency: { kind: 'tinted' },
        },
        {
          name: 'B',
          hex: '#0066d9',
          transparency: { kind: 'tinted' },
        },
      ]),
    );
    await Sets.restoreSetup();
    const fs = Sets.activeSet().filaments;
    expect(fs[0].transparency).toEqual({ kind: 'clear' });
    expect(fs[1].transparency).toEqual({ kind: 'tinted' });
  });

  it('material and transparency survive a save and restore', async () => {
    await Sets.editActiveSet((fs) =>
      fs.map((f, i) =>
        i === 0
          ? {
              ...f,
              material: 'PLA',
              transparency: { kind: 'clear' as const, attenuationMm: 4 },
            }
          : f,
      ),
    );
    await Sets.restoreSetup();
    expect(Sets.activeSet().filaments[0]).toMatchObject({
      material: 'PLA',
      transparency: { kind: 'clear', attenuationMm: 4 },
    });
  });
});

describe('printer model and filament count', () => {
  it('editing the old set changes it in place and leaves BUILTIN_SET untouched', async () => {
    const before = JSON.stringify(BUILTIN_SET);
    const s = await Sets.editActiveSet((fs) =>
      fs.map((f, i) => (i === 4 ? { ...f, name: 'Other white' } : f)),
    );
    expect(s.id).toBe('cmykw');
    expect(s.filaments[4].name).toBe('Other white');
    expect(JSON.stringify(BUILTIN_SET)).toBe(before);
    expect(Sets.allSets()).toHaveLength(1);
  });

  it('the P3C goes to 7 filaments (stored profile) and back to 5 (built-in profile)', async () => {
    await Sets.setFilamentCount(7);
    expect(Sets.activeSet().filaments).toHaveLength(7);
    expect(Sets.activePrinter()).toMatchObject({
      modelId: 'bambu-p3c',
      physicalSlots: 7,
    });
    expect(Sets.setupProblems()).toEqual([]);
    await Sets.setFilamentCount(5);
    expect(Sets.activePrinter()).toBe(P3C_PROFILE);
  });

  it('fewer than 5 filaments keep the 5 physical P3C slots (mixed slots after them)', async () => {
    await Sets.setFilamentCount(3);
    expect(Sets.activePrinter()).toBe(P3C_PROFILE);
  });

  it('a model with a bound reports a set that is too big', async () => {
    await Sets.selectModel('bambu-x1-carbon');
    await Sets.editActiveSet((fs) => [
      ...fs,
      ...Array.from({ length: 12 }, (_, i) => ({
        slot: 6 + i,
        name: `F${i}`,
        hex: '#808080',
      })),
    ]);
    expect(Sets.activeSet().filaments).toHaveLength(17);
    expect(Sets.setupProblems().join(' ')).toMatch(/takes up to 16/);
  });
});

describe('editing a filament keeps the table entries that do not use it', () => {
  it('only recipes with the changed slot fall back to the estimate; the re-bake touches only those', async () => {
    await Sets.resetSetupForTests({ old: true });
    const before = Cal.currentTable();
    const key = (r: { c: number[]; r: number[] }) =>
      r.c.join(',') + '|' + r.r.join(',');
    const old = new Map(before.recipes.map((r) => [key(r), r]));
    await Sets.editActiveSet((fs) =>
      fs.map((f) => (f.slot === 5 ? { ...f, hex: '#cfe8d8', td: 3 } : f)),
    );
    const seeded = Cal.currentTable();
    expect(seeded.recipes.length).toBeGreaterThan(100);
    let kept = 0;
    let est = 0;
    for (const r of seeded.recipes) {
      const o = old.get(key(r));
      if (r.c.includes(5)) {
        est++;
        expect(o && o.lin[0]).not.toEqual(r.lin[0]);
      } else {
        kept++;
        expect(r).toBe(o);
      }
    }
    expect(kept).toBeGreaterThan(50);
    expect(est).toBeGreaterThan(50);
    // the re-bake of slot 5 only (low photons) keeps every other entry as it was
    const built = await Sets.rebuildActiveTable({
      photons: 200,
      workers: 0,
      onlySlots: [4],
      base: seeded,
    });
    for (const r of built.table.recipes)
      if (!r.c.includes(5))
        expect(r).toBe(seeded.recipes.find((x) => key(x) === key(r)));
    expect(built.table.recipes.length).toBe(seeded.recipes.length);
    await Sets.resetSetupForTests({ old: true });
    // 109 s on the CI runner before Dec 10 (limit 120 s); the re-bake time is unrelated to the optimiser
  }, 300_000);
  it('a filament named by its product line gets its colour as label, not the first letter', () => {
    const l = abbreviations([
      { slot: 1, name: 'PLA Basic Jade White', hex: '#ccc' },
      { slot: 2, name: 'PETG Translucent Black', hex: '#111' },
      { slot: 3, name: 'Cobalt Blue', hex: '#00f' },
    ]);
    expect(l).toEqual(['W', 'K', 'C']);
  });
});
