import { describe, expect, it } from 'vitest';
import type { CalState, FilamentCal } from './filamentStatus';
import { setupStatus, type SetupInput } from './setupStatus';

const cal = (...states: CalState[]): FilamentCal[] =>
  states.map((state, i) => ({ slot: i + 1, name: `F${i + 1}`, state }));
const all = cal('calibrated', 'calibrated');
const status = (over: Partial<SetupInput> = {}) =>
  setupStatus({
    setName: 'My CMYKW',
    cal: all,
    keys: ['k1', 'k2', 'k3', 'k4', 'k5'],
    notSaved: false,
    updating: null,
    notInUse: false,
    rough: false,
    apart: false,
    ...over,
  });
const rings = (s: ReturnType<typeof status>) => s.spools.map((x) => x.ring);

describe('setupStatus: every row of the setup chip table', () => {
  it('nothing of the user’s and an own set without calibration: dashed, Estimate, Calibrate', () => {
    for (const setName of ['Starter set', 'My CMYKW']) {
      const s = status({ setName, cal: cal('uncalibrated', 'uncalibrated') });
      expect(s).toMatchObject({
        setName,
        words: 'Estimate',
        symbol: 'estimate',
        tone: 'warn',
        action: { kind: 'calibrate', label: 'Calibrate' },
      });
      expect(rings(s)).toEqual(['dashed', 'dashed']);
    }
  });

  it('some calibrated: mixed rings, the count, and the one missing filament by name', () => {
    const s = status({ cal: cal('calibrated', 'uncalibrated') });
    expect(s).toMatchObject({
      words: '1 of 2 calibrated',
      symbol: 'partial',
      action: { kind: 'calibrate', label: 'Calibrate F2' },
    });
    expect(rings(s)).toEqual(['solid', 'dashed']);
    expect(
      status({ cal: cal('calibrated', 'uncalibrated', 'uncalibrated') }).action
        ?.label,
    ).toBe('Calibrate');
  });

  it('all calibrated: solid, green, Recalibrate', () => {
    const s = status();
    expect(s).toMatchObject({
      words: 'Calibrated',
      symbol: 'done',
      tone: 'ok',
      action: { kind: 'calibrate', label: 'Recalibrate' },
    });
    expect(rings(s)).toEqual(['solid', 'solid']);
  });

  it('calibrated elsewhere: solid, names the other printer', () => {
    const s = status({
      cal: cal('elsewhere', 'elsewhere'),
      calibratedOn: 'P3C',
    });
    expect(s).toMatchObject({
      words: 'Calibrated on a P3C',
      symbol: 'elsewhere',
      action: { kind: 'calibrate', label: 'Calibrate on this printer' },
    });
    expect(rings(s)).toEqual(['solid', 'solid']);
  });

  it('every filament calibrated but never as this set', () => {
    expect(status({ apart: true })).toMatchObject({
      words: 'Calibrated separately',
      action: { label: 'Calibrate together' },
    });
  });

  it('updating: keeps the last true rings, shows progress and Stop', () => {
    const none = cal('uncalibrated', 'uncalibrated');
    const lastRings = new Map([['k1', 'solid' as const]]);
    const s = status({ cal: none, updating: { progress: 0.62 }, lastRings });
    expect(s).toMatchObject({
      words: 'Updating 62%',
      symbol: 'working',
      tone: 'mute',
      action: { kind: 'stop', label: 'Stop' },
    });
    // a filament that was not there before is never drawn as calibrated
    expect(rings(s)).toEqual(['solid', 'dashed']);
    expect(status({ updating: { progress: null } })).toMatchObject({
      words: 'Updating',
      action: null,
    });
  });

  it('calibration not in use and a failed estimate: dashed and Try again', () => {
    const none = cal('uncalibrated', 'uncalibrated');
    expect(status({ cal: none, notInUse: true })).toMatchObject({
      words: 'Calibration not in use',
      symbol: 'warn',
      action: { kind: 'retry', label: 'Try again' },
    });
    expect(status({ cal: none, rough: true })).toMatchObject({
      words: 'Rough estimate',
      action: { kind: 'retry' },
    });
  });

  it('the browser cannot store: rings as they are, Not saved, Save file', () => {
    const s = status({ notSaved: true });
    expect(s).toMatchObject({
      words: 'Not saved',
      symbol: 'warn',
      action: { kind: 'save', label: 'Save file' },
    });
    expect(rings(s)).toEqual(['solid', 'solid']);
  });

  it('priority: not saved, updating, not in use, rough, elsewhere, count', () => {
    const everything: Partial<SetupInput> = {
      notSaved: true,
      updating: { progress: 0.5 },
      notInUse: true,
      rough: true,
      calibratedOn: 'P3C',
    };
    const order = ['notSaved', 'updating', 'notInUse', 'rough', 'calibratedOn'];
    const kinds = order.map((key) => {
      const kind = status(everything).kind;
      delete everything[key as keyof SetupInput];
      return kind;
    });
    expect([...kinds, status(everything).kind]).toEqual([
      'not-saved',
      'updating',
      'not-in-use',
      'rough',
      'elsewhere',
      'calibrated',
    ]);
  });
});
