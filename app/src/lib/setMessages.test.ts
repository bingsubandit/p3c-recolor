// Printer key on calibrations, material rules (export refusal, no cross-material mixes), plain set notes
// and distinct filament labels.
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_SET,
  PRESETS,
  abbreviations,
  quickTable,
  recipePlanFor,
  type FilamentSet,
} from './filaments';
import { EXPORT_NON_PLA, exportBlockMessage, materialOf } from './materials';
import * as Sets from './sets';
import { LIBRARY_KEY, loadLibrary } from './calibration/library';
import { cloneModel } from './lightmodel/model';
import * as Cal from './calibration/store';
import { calibratedElsewhere, setNotes } from './setNotes';
import {
  P3C_ID,
  P3C_PROFILE,
  printerComparable,
  printerKey,
  profileFromTemplate,
} from './printers';
import { exportP3C } from './threemf/export';
import { load } from './threemf/load';
import { planCalibrationV3 } from './calibration/v3/plate';
import { assignmentFor } from './optimizer';
import { fixtureBytes } from '../../tests/helpers';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const fil = (
  slot: number,
  name: string,
  hex: string,
  extra: Partial<FilamentSet['filaments'][number]> = {},
) => ({ slot, name, hex, ...extra });
const set = (fs: FilamentSet['filaments']): FilamentSet => ({
  id: 'x',
  name: 'x',
  filaments: fs,
});
const cmy = (): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'sm-cmy' }),
  ) as FilamentSet;

describe('printer key on calibrations', () => {
  it('a fit records the active printer; an old entry without the key counts as the P3C', async () => {
    await Sets.saveSet(cmy());
    const m = cloneModel(Cal.currentModel());
    await Sets.recordFit(m);
    // made on the P3C: the key is stored and read back
    expect(Sets.calibrationStatus().every((f) => f.printer === P3C_ID)).toBe(
      true,
    );
    // an entry stored before the field existed has no printer and reads as P3C
    const lib = JSON.parse(mem.get(LIBRARY_KEY)!);
    for (const e of Object.values(lib.entries) as { printer?: string }[])
      delete e.printer;
    mem.set(LIBRARY_KEY, JSON.stringify(lib));
    expect(
      Object.values(loadLibrary().entries).every(
        (e) => e.printer === undefined,
      ),
    ).toBe(true);
    expect(Sets.calibrationStatus().every((f) => f.printer === P3C_ID)).toBe(
      true,
    );
  }, 60_000);

  it('a calibration made on another printer is for that printer, and "on a P3C" otherwise', async () => {
    await Sets.selectModel('bambu-x1-carbon');
    await Sets.saveSet(cmy());
    await Sets.recordFit(cloneModel(Cal.currentModel()));
    const st = Sets.calibrationStatus();
    expect(st.every((f) => f.printer === 'bambu-x1-carbon')).toBe(true);
    const here = printerKey(Sets.activePrinter());
    expect(here).toBe('bambu-x1-carbon');
    expect(calibratedElsewhere(st, here)).toBeUndefined();
    expect(calibratedElsewhere(st, P3C_ID)).toBe('bambu-x1-carbon');
    // shipped CMYKW (no printer stored) read on the X1: made on the P3C
    const built = Sets.calibrationStatus(BUILTIN_SET);
    expect(calibratedElsewhere(built, here)).toBe(P3C_ID);
    expect(calibratedElsewhere(built, printerKey(P3C_PROFILE))).toBeUndefined();
  }, 60_000);

  it('a v1 library file that predates the key loads unchanged', () => {
    mem.set(
      LIBRARY_KEY,
      JSON.stringify({
        version: 2,
        entries: {
          a: {
            id: 'a',
            name: 'A',
            hex: '#fff',
            optics: { mut: [1, 1, 1], alb: [1, 1, 1] },
            fittedAt: '2026-01-01',
            source: 'calibration',
          },
        },
      }),
    );
    expect(loadLibrary().entries.a.printer).toBeUndefined();
  });
});

describe('uploaded template printers', () => {
  const tpl = (settings: Record<string, unknown>) =>
    profileFromTemplate(
      'up-1',
      {
        template: {
          settings: settings as never,
          sliceInfo: '',
          filamentSettings: [],
          application: 'BambuStudio-02.09.02.62',
        },
        info: {
          printerName: 'mine',
          filamentCount: 5,
          application: 'x',
          supportsMixed: true,
        },
      },
      5,
    );
  const statusesOnP3C = () => Sets.calibrationStatus(BUILTIN_SET);
  it('a template of a P3C project is the P3C: no mismatch note', () => {
    const p = tpl({ printer_model: 'Bambu Lab P3C' });
    expect(printerKey(p)).toBe(P3C_ID);
    expect(printerComparable(p)).toBe(true);
    expect(calibratedElsewhere(statusesOnP3C(), printerKey(p))).toBeUndefined();
    // matched by the preset name as well
    const q = tpl({ printer_settings_id: 'Bambu Lab P3C 0.4 nozzle' });
    expect(printerKey(q)).toBe(P3C_ID);
  });
  it('a template of an A1 mini is the A1 mini', () => {
    const p = tpl({ printer_model: 'Bambu Lab A1 mini' });
    expect(printerKey(p)).toBe('bambu-a1-mini');
    expect(calibratedElsewhere(statusesOnP3C(), printerKey(p))).toBe(P3C_ID);
  });
  it('an unknown template says nothing about the printer', () => {
    const p = tpl({ printer_model: 'Some Other Printer' });
    expect(printerComparable(p)).toBe(false);
    expect(printerKey(p)).toBe('custom:up-1');
  });
});

describe('materials', () => {
  const petg = (slot: number, name = 'PETG') =>
    fil(slot, name, '#cccccc', { material: 'PETG' });
  it('PLA variants and no material are PLA', () => {
    expect(materialOf({})).toBe('PLA');
    expect(materialOf({ material: 'PLA+' })).toBe('PLA');
    expect(materialOf({ material: ' petg ' })).toBe('PETG');
  });
  it('export is refused with a plain message naming the filament; PLA sets pass', () => {
    expect(EXPORT_NON_PLA).toBe(false);
    expect(exportBlockMessage(BUILTIN_SET.filaments)).toBeNull();
    const msg = exportBlockMessage([
      fil(1, 'Cyan', '#00f'),
      petg(2, 'Clear PETG'),
    ]);
    expect(msg).toContain('Clear PETG');
    expect(msg).toContain('not available yet');
    expect(msg).toContain('PLA settings');
    expect(msg).not.toMatch(/role/i);
  });
  it('exportP3C throws that message for a PETG set and still exports PLA', async () => {
    const m = await load(fixtureBytes('painted_cube.3mf'));
    const asg = m.usedExtruders.map((e) =>
      assignmentFor(e, { slots: [1], ratios: [1] }),
    );
    const bad = set([fil(1, 'Cyan', '#00f'), petg(2, 'Black PETG')]);
    await expect(exportP3C(m, asg, { set: bad })).rejects.toThrow(
      /Black PETG.*not available yet/,
    );
    const bytes = await exportP3C(m, asg, { set: BUILTIN_SET });
    expect(
      Object.keys((await JSZip.loadAsync(bytes)).files).length,
    ).toBeGreaterThan(5);
  });
  it('no recipe mixes materials; all-PLA sets keep the full plan', () => {
    const s = set([
      fil(1, 'A', '#f00'),
      fil(2, 'B', '#0f0'),
      petg(3),
      fil(4, 'D', '#00f', { material: 'PETG' }),
    ]);
    const plan = recipePlanFor(s);
    for (const r of plan.specs) {
      const mats = new Set(r.comps.map((c) => materialOf(s.filaments[c])));
      expect(mats.size).toBe(1);
    }
    expect(
      plan.specs.some(
        (r) => r.comps.length === 2 && r.comps[0] === 0 && r.comps[1] === 1,
      ),
    ).toBe(true);
    expect(
      plan.specs.some(
        (r) => r.comps.length === 2 && r.comps[0] === 2 && r.comps[1] === 3,
      ),
    ).toBe(true);
    expect(plan.count).toBe(plan.specs.length);
    expect(quickTable(s).recipes.length).toBe(plan.count);
    expect(recipePlanFor(BUILTIN_SET).count).toBe(1905);
  });
});

describe('plates for a set with two materials', () => {
  it('the plates hold no mix across materials and do not throw', async () => {
    await Sets.saveSet({
      id: 'mixmat',
      name: 'PLA and PETG',
      filaments: [
        fil(1, 'White', '#f4f4f4', { td: 5 }),
        fil(2, 'Red', '#d02020', { td: 3 }),
        fil(3, 'Black PETG', '#101010', { td: 0.7, material: 'PETG' }),
      ],
    });
    const plan = planCalibrationV3();
    const fs = Sets.activeSet().filaments;
    for (const r of plan.units.map((u) => u.recipe))
      expect(new Set(r.slots.map((s) => materialOf(fs[s - 1]))).size).toBe(1);
    expect(plan.units.length).toBeGreaterThan(0);
  }, 60_000);
});

describe('set notes (plain language)', () => {
  const ids = (s: FilamentSet, o = {}) => setNotes(s, o).map((n) => n.id);
  it('a single filament: the plain sentence, nothing technical', () => {
    const n = setNotes(set([fil(1, 'Red', '#f00')]));
    expect(n).toHaveLength(1);
    expect(n[0].text).toBe(
      'Add at least a second filament to calibrate mixes.',
    );
  });
  it('the shipped set has no notes', () =>
    expect(setNotes(BUILTIN_SET)).toEqual([]));
  it('no white and no black', () => {
    const s = set([
      fil(1, 'Red', '#d02020', { td: 3 }),
      fil(2, 'Blue', '#2040d0', { td: 3 }),
      fil(3, 'Green', '#30a030', { td: 3 }),
    ]);
    // low contrast paper note takes over for a CMY-like set
    expect(ids(s)).toContain('paper');
    const withBlack = set([
      fil(1, 'Grey', '#a8a8a8', { td: 3 }),
      fil(2, 'Black', '#101010', { td: 0.7 }),
    ]);
    const t = setNotes(withBlack).find((n) => n.id === 'no-white')!;
    expect(t.text).toContain('white paper');
    expect(ids(withBlack)).not.toContain('no-black');
  });
  it('a translucent black is not a dark reference', () => {
    const s = set([
      fil(1, 'White', '#f4f4f4', { td: 5 }),
      fil(2, 'Mist Black', '#202020', { td: 12 }),
    ]);
    const n = setNotes(s).find((x) => x.id === 'no-black')!;
    expect(n.text).toContain('estimate until it is measured');
  });
  it('clear or see-through, PETG and another printer', () => {
    const s = set([
      fil(1, 'White', '#f4f4f4', { td: 5 }),
      fil(2, 'Black', '#101010', { td: 0.7 }),
      fil(3, 'Clear', '#f0f0f0', {
        material: 'PETG',
        transparency: { kind: 'clear' },
      } as never),
    ]);
    const n = setNotes(s, { calibratedOn: P3C_ID });
    expect(n.map((x) => x.id)).toEqual(['see-through', 'material', 'printer']);
    expect(n[0].text).toContain('does not use see-through settings yet');
    expect(n[1].text).toContain('Export is blocked');
    expect(n[2].text).toBe(
      'Calibration was done on a P3C. Another printer can lay the colours down a little differently.',
    );
    for (const x of n) expect(x.text).not.toMatch(/\brole\b/i);
  });
});

describe('filament labels', () => {
  const L = (names: string[]) =>
    abbreviations(names.map((n, i) => fil(i + 1, n, '#808080')));
  it('the shipped set keeps C M Y K W', () =>
    expect(abbreviations(BUILTIN_SET.filaments)).toEqual([
      'C',
      'M',
      'Y',
      'K',
      'W',
    ]));
  it('black is K, two blues and a clear next to a cyan are told apart', () => {
    expect(L(['Black', 'White'])).toEqual(['K', 'W']);
    expect(L(['Black', 'Blue', 'Brown'])).toEqual(['K', 'Bl', 'Br']);
    expect(L(['Blue', 'Blue'])).toEqual(['B', 'B2']);
    const withCyan = abbreviations([
      ...BUILTIN_SET.filaments.slice(0, 3),
      fil(4, 'Clear', '#eee'),
      fil(5, 'Cobalt Blue', '#00f'),
    ]);
    expect(withCyan).toEqual(['C', 'M', 'Y', 'Cl', 'Co']);
    expect(new Set(withCyan).size).toBe(5);
  });
});
