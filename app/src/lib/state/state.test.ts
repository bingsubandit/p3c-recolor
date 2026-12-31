import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { createAutosaver } from './autosave';
import {
  LEFT_MAX,
  LEFT_MIN,
  PANEL_DEFAULT,
  PANEL_MAX,
  PANEL_MIN,
  SESSION_VERSION,
  cleanPalette,
  clearProject,
  emptySession,
  loadProjectFiles,
  loadSession,
  parseSession,
  saveProjectFiles,
  saveSession,
  type ProjectState,
  type SessionState,
} from './session';
import { KEYS } from './storage';
import { installMemStorage } from '../../../tests/helpers/memStorage';

const mem = installMemStorage();
beforeEach(() => mem.clear());
afterEach(() => {
  removeFakeIdb();
  vi.useRealTimers();
});

const project = () => ({
  name: 'cube',
  palette: {
    targets: { 1: '#FF0000', 2: '#00FF00' },
    recipes: {
      1: { slots: [1], ratios: [1] },
      2: { slots: [2, 3], ratios: [0.5, 0.5] },
    },
    locked: [2],
    links: [[1, 2]] as [number, number][],
    separated: [],
    size: 4,
    lambda: 0.5,
  },
  params: { simplicityPenalty: 2 },
  tex: { sizeMm: 80, paletteSize: 6 },
  hidden: [2],
  active: 1,
});
/** `project()`'s content as a session holds it. */
const plate = (from: object = project()): ProjectState => {
  const { name, tex, ...rest } = from as ReturnType<typeof project>;
  return {
    ...rest,
    objects: [
      {
        id: 1,
        name,
        colours: { 1: 1, 2: 2 },
        record: 'project-files',
        at: null,
        tex,
      },
    ],
  };
};
/** A stored session holding `p`. */
const stored = (p: object = project(), prefs: object = {}) => ({
  v: SESSION_VERSION,
  prefs,
  project: plate(p),
});
const full = (): SessionState => ({
  v: SESSION_VERSION,
  prefs: { panelWidth: 500, mode: 'painted', transparency: false },
  project: plate(),
});
describe('palette fields', () => {
  it('rejects another version and keeps the clean session', () => {
    for (const v of [1, SESSION_VERSION - 1, SESSION_VERSION + 1])
      expect(parseSession({ ...full(), v })).toEqual(emptySession());
  });
  it('round-trips transparency and sanitises bad entries', () => {
    const p = project();
    const good = {
      kind: 'tinted',
      tintHex: '#112233',
      attenuationMm: 2,
      thicknessMm: 'auto',
      background: 'white',
    };
    const raw = stored({
      ...p,
      palette: {
        ...p.palette,
        transparency: { 1: good, 2: { kind: 'glass' }, 9: { kind: 'clear' } },
      },
    });
    const s = parseSession(JSON.parse(JSON.stringify(raw)));
    expect(s.project!.palette.transparency).toEqual({ 1: good });
    expect(parseSession(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it('keeps the filament slot of a see-through setting and drops a bad one', () => {
    const p = project();
    const mk = (slot: unknown) =>
      parseSession(
        JSON.parse(
          JSON.stringify(
            stored({
              ...p,
              palette: {
                ...p.palette,
                transparency: { 1: { kind: 'clear', slot } },
              },
            }),
          ),
        ),
      ).project!.palette.transparency;
    expect(mk(5)).toEqual({ 1: { kind: 'clear', slot: 5 } });
    expect(mk(-1)).toEqual({ 1: { kind: 'clear' } });
    expect(mk('x')).toEqual({ 1: { kind: 'clear' } });
  });
  it('keeps the added colour of a see-through setting and drops a bad one', () => {
    const p = project();
    const mk = (mix: unknown) =>
      parseSession(
        JSON.parse(
          JSON.stringify(
            stored({
              ...p,
              palette: {
                ...p.palette,
                transparency: { 1: { kind: 'clear', mix } },
              },
            }),
          ),
        ),
      ).project!.palette.transparency;
    expect(mk({ slot: 1, share: 0.2 })).toEqual({
      1: { kind: 'clear', mix: { slot: 1, share: 0.2 } },
    });
    expect(mk({ slot: 1, share: 2 })).toEqual({ 1: { kind: 'clear' } });
  });
});

describe('session round trip', () => {
  it('saves and restores prefs and project', () => {
    expect(saveSession(full())).toBe(true);
    expect(loadSession()).toEqual(full());
  });
  it('defaults when nothing is stored', () => {
    expect(loadSession()).toEqual(emptySession());
  });
  it('survives JSON key stringification of numeric ids', () => {
    saveSession(full());
    const back = loadSession().project!;
    expect(back.palette.recipes[2].slots).toEqual([2, 3]);
    expect(back.palette.locked).toEqual([2]);
  });
});

describe('print orientation in the project state', () => {
  const rot = [1, 0, 0, 0, 0, -1, 0, 1, 0]; // a quarter turn about x
  const turned = (r: unknown) => ({
    ...full(),
    project: {
      ...plate(),
      objects: [{ ...plate().objects[0], rot: r as number[] }],
    },
  });
  it('is saved with the project and restored', () => {
    saveSession(turned(rot));
    expect(loadSession().project!.objects[0].rot).toEqual(rot);
  });
  it('a project has none until turned; a bad one (not a rotation) is dropped', () => {
    expect(parseSession(full()).project!.objects[0].rot).toBeUndefined();
    for (const bad of [
      [1, 2, 3],
      [2, 0, 0, 0, 1, 0, 0, 0, 1],
      [1, 0, 0, 0, 1, 0, 0, 0, -1],
      'x',
    ])
      expect(parseSession(turned(bad)).project!.objects[0].rot).toBeUndefined();
  });
});

describe('a plate of objects', () => {
  it('a session reads back as written, two objects and places included', () => {
    const two: SessionState = {
      ...full(),
      project: {
        ...plate(),
        objects: [
          { ...plate().objects[0], at: [20, 30] },
          {
            ...plate().objects[0],
            id: 2,
            record: 'project-files-2',
            colours: { 1: 2, 3: 1 },
          },
        ],
      },
    };
    expect(parseSession(JSON.parse(JSON.stringify(two)))).toEqual(two);
  });
  it('keeps the items and file name of a share, and nothing unusable of them', () => {
    const object = (extra: object) =>
      parseSession({
        ...full(),
        project: {
          ...plate(),
          objects: [{ ...plate().objects[0], ...extra }],
        },
      }).project!.objects[0];
    expect(object({ items: [1, 0], file: 'vase' })).toMatchObject({
      items: [1, 0],
      file: 'vase',
    });
    for (const items of [[], [-1], 'x', [0.5]]) {
      const o = object({ items, file: 'vase' });
      expect(o.items).toBeUndefined();
      expect(o.file).toBeUndefined();
    }
  });
  it('drops an unusable object, and a project left with none', () => {
    const bad = { ...plate().objects[0], colours: {} };
    const s = (objects: unknown[]) =>
      parseSession({ ...full(), project: { ...plate(), objects } }).project;
    expect(s([bad, plate().objects[0]])!.objects).toHaveLength(1);
    expect(s([bad])).toBeNull();
    expect(
      parseSession(stored({ ...project(), palette: 'x' })).project,
    ).toBeNull();
    expect(parseSession({ ...full(), project: null }).project).toBeNull();
  });
});

describe('corrupt or odd data starts clean and never throws', () => {
  it.each([
    ['not json', '{nope'],
    ['empty object', '{}'],
    ['array', '[]'],
    ['future version', JSON.stringify({ v: 99, prefs: {} })],
    ['string', '"hi"'],
  ])('%s', (_n, text) => {
    mem.set(KEYS.session, text);
    expect(loadSession()).toEqual(emptySession());
  });
  it('clamps the panel width and drops bad fields individually', () => {
    const s = parseSession({
      v: SESSION_VERSION,
      prefs: { panelWidth: 99999, mode: 'sideways', transparency: 'yes' },
      project: { name: 'x', palette: { targets: { 1: 'red' } } },
    });
    expect(s.prefs).toEqual({
      panelWidth: PANEL_MAX,
      mode: 'predicted',
      transparency: null,
    });
    expect(s.project).toBeNull(); // palette without a valid colour is unusable
    expect(
      parseSession({ v: SESSION_VERSION, prefs: { panelWidth: 1 } }).prefs
        .panelWidth,
    ).toBe(PANEL_MIN);
    expect(
      parseSession({ v: SESSION_VERSION, prefs: { panelWidth: NaN } }).prefs
        .panelWidth,
    ).toBe(PANEL_DEFAULT);
  });
  it('keeps the palette panel width only when set, within its limits', () => {
    const left = (leftWidth: unknown) =>
      parseSession({ v: SESSION_VERSION, prefs: { leftWidth } }).prefs
        .leftWidth;
    expect(left(undefined)).toBeUndefined();
    expect(left('wide')).toBeUndefined();
    expect(left(400)).toBe(400);
    expect(left(1)).toBe(LEFT_MIN);
    expect(left(9999)).toBe(LEFT_MAX);
  });
  it('sanitises recipes, locks and params inside an otherwise valid project', () => {
    const p = project() as unknown as Record<string, unknown>;
    (p.palette as Record<string, unknown>).recipes = {
      1: { slots: [1], ratios: [1] },
      2: { slots: [1, 2], ratios: [1] }, // length mismatch
      x: { slots: [1], ratios: [1] },
    };
    (p.palette as Record<string, unknown>).locked = [1, 'a', 2.5];
    p.params = { simplicityPenalty: 'lots' };
    p.hidden = 'nope';
    const got = parseSession(stored(p)).project!;
    expect(Object.keys(got.palette.recipes)).toEqual(['1']);
    expect(got.palette.locked).toEqual([1]);
    expect(got.params.simplicityPenalty).toBe(1);
    expect(got.hidden).toEqual([]);
  });
});

describe('project files (IndexedDB)', () => {
  it('round trips file bytes and clearProject removes them with the project, keeping prefs', async () => {
    const { stores } = installFakeIdb();
    const data = new Uint8Array([1, 2, 3]).buffer;
    expect(await saveProjectFiles([{ name: 'a.3mf', data }])).toBe(true);
    const back = await loadProjectFiles();
    expect(back?.[0].name).toBe('a.3mf');
    expect(new Uint8Array(back![0].data)).toEqual(new Uint8Array([1, 2, 3]));
    saveSession(full());
    await clearProject();
    expect(await loadProjectFiles()).toBeNull();
    expect(stores.get('blobs')!.size).toBe(0);
    const s = loadSession();
    expect(s.project).toBeNull();
    expect(s.prefs.panelWidth).toBe(500);
  });
  it('is null for malformed blobs and when IndexedDB is missing', async () => {
    const { stores } = installFakeIdb();
    await saveProjectFiles([{ name: 'a', data: new ArrayBuffer(1) }]);
    stores.get('blobs')!.set('project-files', [{ name: 5 }]);
    expect(await loadProjectFiles()).toBeNull();
    removeFakeIdb();
    expect(await loadProjectFiles()).toBeNull();
    expect(await saveProjectFiles([])).toBe(false);
    await expect(clearProject()).resolves.toBeUndefined();
  });
});

describe('autosave', () => {
  it('debounces, keeps the latest value, flushes and cancels', async () => {
    vi.useFakeTimers();
    const write = vi.fn();
    const a = createAutosaver<number>(write, 100);
    a.schedule(1);
    a.schedule(2);
    vi.advanceTimersByTime(99);
    expect(write).not.toHaveBeenCalled();
    a.schedule(3);
    vi.advanceTimersByTime(99);
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await a.flush();
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(3);
    a.schedule(4);
    await a.flush();
    expect(write).toHaveBeenLastCalledWith(4);
    a.schedule(5);
    a.cancel();
    vi.advanceTimersByTime(1000);
    await a.flush();
    expect(write).toHaveBeenCalledTimes(2);
  });
  it('a failing write does not stop later ones', async () => {
    const write = vi
      .fn()
      .mockRejectedValueOnce(new Error('quota'))
      .mockResolvedValue(undefined);
    const a = createAutosaver<number>(write, 0);
    a.schedule(1);
    await a.flush();
    a.schedule(2);
    await a.flush();
    expect(write).toHaveBeenCalledTimes(2);
  });
});

describe('legacy keys', () => {
  it('stay registered unchanged so stored calibrations, setups and corrections keep loading', () => {
    expect(KEYS.calibration).toBe('p3c-recolor.calibration.v1');
    expect(KEYS.calibrationSetPrefix).toBe('p3c-recolor.calibration.v1.set.');
    expect(KEYS.setup).toBe('p3c-recolor.setup.v1');
    expect(KEYS.corrections).toBe('p3c-recolor.corrections.v1');
    expect(KEYS.library).toBe('p3c-recolor.filament-library.v1');
  });
});

describe('transparency percentage in a session', () => {
  const read = (t: object) =>
    cleanPalette({ targets: { 1: '#112233' }, transparency: { 1: t } })
      ?.transparency;
  it('is kept beside the old fields, without a version step', () => {
    expect(SESSION_VERSION).toBe(5);
    const full = { kind: 'clear', percent: 65, slot: 2, thicknessMm: 1.2 };
    expect(read(full)).toEqual({ 1: full });
  });
  it('0 percent is no setting, and a value outside 0 to 100 is dropped', () => {
    expect(read({ kind: 'clear', percent: 0 })).toBeUndefined();
    expect(read({ kind: 'clear', percent: 140 })).toEqual({
      1: { kind: 'clear' },
    });
  });
});
