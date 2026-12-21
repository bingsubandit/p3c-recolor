import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { BUILTIN_SET } from '../filaments';
import { P3C_ID } from '../printers';
import { KEYS, idbPut } from '../state/storage';
import { LIGHT_KEY } from '../viewerLightPrefs';
import { filamentKey, identityOfLegacy } from './identity';
import { migrateLegacy, type LegacyTexts } from './migrate';
import { parseUserState } from './schema';
import {
  buildUserStateFromLegacy,
  loadUserState,
  readLegacyTexts,
  saveUserState,
} from './store';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
};
beforeEach(() => mem.clear());
afterEach(() => removeFakeIdb());

const AT = '2026-12-21T00:00:00.000Z';
const BUILTIN_KEYS = BUILTIN_SET.filaments.map((f) =>
  filamentKey(identityOfLegacy(f)),
);
const j = JSON.stringify;

/** A small synthetic calibration slot (the CalibrationFile of calibration/store.ts) for `n` filaments. */
function slot(
  n: number,
  meta: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) {
  const row = (v: number) =>
    Array.from({ length: n }, (_, i) => [v + i, v + i + 0.5, v + i + 1]);
  return {
    app: 'p3c-recolor',
    kind: 'calibration',
    version: 1,
    meta,
    model: {
      mut: row(1),
      albedo: row(0.1),
      rback: 0.9,
      ri: 1.4,
      layer: 0.2,
      depth: 3,
      ...extra,
    },
    table: {
      version: 't',
      angles_deg: [90, 60],
      recipes: [{ x: 1 }],
      filaments: [],
    },
  };
}
const identityOf = (
  fs: {
    brand?: string;
    name: string;
    hex: string;
    td?: number;
    material?: string;
  }[],
) =>
  j(
    fs.map((f) => [
      f.brand ?? null,
      f.name,
      f.hex.toLowerCase(),
      f.td ?? null,
      f.material ?? null,
    ]),
  );

const ownerFile = new URL(
  '../../../../project/calibrations/owner-p3c-2026-12-10.json',
  import.meta.url,
);

describe('filament identity', () => {
  it('maps the shipped five to the owner spool identities, ignoring hex and TD', () => {
    expect(BUILTIN_KEYS).toEqual([
      'snapmaker|translucent|cyan|pla',
      'snapmaker|translucent|magenta|pla',
      'snapmaker|translucent|yellow|pla',
      'overture|basic|black|pla',
      'bambu|basic|jade white|pla',
    ]);
    // a legacy filament of the same brand and name under another hex is the same filament
    expect(
      filamentKey(identityOfLegacy({ brand: ' SNAPMAKER ', name: 'cyan' })),
    ).toBe(BUILTIN_KEYS[0]);
  });
  it('treats a filament with no recorded material as PLA, and keeps other materials apart', () => {
    expect(filamentKey(identityOfLegacy({ brand: 'Acme', name: 'Red' }))).toBe(
      'acme||red|pla',
    );
    expect(
      filamentKey(
        identityOfLegacy({ brand: 'Acme', name: 'Red', material: 'PETG' }),
      ),
    ).toBe('acme||red|petg');
    expect(
      filamentKey(
        identityOfLegacy({
          brand: 'Overture',
          name: 'Black',
          material: 'PETG',
        }),
      ),
    ).toBe('overture||black|petg');
  });
});

describe('the owner Dec 10 calibration file', () => {
  it.skipIf(!existsSync(ownerFile))(
    'maps to the built-in identities and matches the built-in loadout',
    () => {
      const text = readFileSync(ownerFile, 'utf8');
      const m = migrateLegacy({ [KEYS.calibration]: text }, AT);
      expect(m.report.skipped).toEqual([]);
      const rec = m.state.calibrations[0];
      expect(m.state.calibrations).toHaveLength(1);
      expect(rec.held).toBeUndefined();
      expect(rec.filaments.map((f) => f.key)).toEqual(BUILTIN_KEYS);
      expect(rec.printerModel).toBe(P3C_ID);
      expect(rec.source).toBe('import');
      const builtin = m.state.loadouts.find((l) => l.id === BUILTIN_SET.id)!;
      expect(builtin.heads).toEqual(BUILTIN_KEYS);
      // the file's own pre-correction identity names other hexes; the keys do not depend on them
      expect(m.state.filaments.map((f) => f.key)).toEqual(
        [...BUILTIN_KEYS].sort(),
      );
    },
  );
});

describe('legacy shapes', () => {
  const custom = {
    id: 'set-a',
    name: 'Mine',
    filaments: [
      {
        slot: 1,
        brand: 'Acme',
        name: 'Red',
        hex: '#aa0000',
        td: 3,
        material: 'PETG',
        id: 'f1',
      },
      {
        slot: 2,
        name: 'Plain',
        hex: '#cccccc',
        transparency: { kind: 'clear' },
      },
    ],
  };
  const setup = {
    printers: [
      {
        id: 'p-x',
        name: 'Mine',
        physicalSlots: 4,
        maxMixComponents: 3,
        modelId: 'bambu-p1s',
        slotRoles: ['colour', 'other'],
      },
      {
        id: 'bambu-p3c-6head',
        name: 'old',
        physicalSlots: 6,
        maxMixComponents: 3,
      },
    ],
    sets: [custom],
    printerId: 'p-x',
    setId: 'set-a',
  };

  it('setup: printers, custom sets as loadouts, filaments with attributes, active ids', () => {
    const m = migrateLegacy({ [KEYS.setup]: j(setup) }, AT);
    const s = m.state;
    expect(s.printers.map((p) => p.id)).toEqual(
      ['bambu-p3c', 'bambu-p3c-heads', 'p-x'].sort(),
    );
    expect(s.printers.find((p) => p.id === 'p-x')).toMatchObject({
      heads: 4,
      modelId: 'bambu-p1s',
      slotRoles: ['colour', 'other'],
    });
    const red = s.filaments.find((f) => f.key === 'acme||red|petg')!;
    expect(red).toMatchObject({ hex: '#aa0000', td: 3, material: 'PETG' });
    expect(red.aliases).toContain('id:f1');
    expect(
      s.filaments.find((f) => f.key === '||plain|pla')?.transparency,
    ).toEqual({ kind: 'clear' });
    expect(s.loadouts.find((l) => l.id === 'set-a')).toMatchObject({
      heads: ['acme||red|petg', '||plain|pla'],
      printerId: 'p-x',
    });
    expect(s.active).toEqual({ printerId: 'p-x', loadoutId: 'set-a' });
  });

  const entry = (name: string, extra: Record<string, unknown> = {}) => ({
    id: `acme|${name}|#aa0000|3`,
    brand: 'Acme',
    name,
    hex: '#aa0000',
    td: 3,
    optics: { mut: [1, 2, 3], alb: [0.1, 0.2, 0.3] },
    fittedAt: '2026-12-01T00:00:00.000Z',
    source: 'calibration',
    ...extra,
  });
  const shared = (fittedAt: string) => ({
    rback: 0.9,
    ri: 1.4,
    layer: 0.2,
    depth: 3,
    fittedAt,
  });

  it('library: per-set fits grouped by fit time with the matching shared terms; other family and printer kept', () => {
    const lib = {
      version: 2,
      entries: {},
      perSet: true,
      sets: {
        'set-a': {
          version: 2,
          entries: {
            a: entry('Red', {
              printer: 'bambu-p1s',
              other: {
                family: 'v2',
                optics: { mut: [4, 5, 6], alb: [0.4, 0.5, 0.6] },
                g: 0.3,
                fittedAt: '2026-12-02T00:00:00.000Z',
                source: 'import',
              },
            }),
            b: entry('Blue'),
            c: entry('Green', { fittedAt: '2026-11-01T00:00:00.000Z' }),
          },
          sharedByFamily: { v1: shared('2026-12-01T00:00:00.000Z') },
        },
      },
    };
    const m = migrateLegacy({ [KEYS.library]: j(lib) }, AT);
    const v1 = m.state.calibrations.filter((c) => c.family === 'v1');
    const v2 = m.state.calibrations.filter((c) => c.family === 'v2');
    expect(v2).toHaveLength(1);
    expect(v2[0].filaments[0]).toMatchObject({ g: 0.3 });
    expect(v2[0].source).toBe('import');
    // Blue (P3C) and Green (older) are separate fits; Red was made on another printer
    expect(
      v1.map((c) => [c.printerModel, c.filaments.map((f) => f.key)]),
    ).toEqual(
      expect.arrayContaining([
        ['bambu-p1s', ['acme||red|pla']],
        [P3C_ID, ['acme||blue|pla']],
        [P3C_ID, ['acme||green|pla']],
      ]),
    );
    const blue = v1.find((c) => c.filaments[0].key === 'acme||blue|pla')!;
    expect(blue.shared).toMatchObject({ rback: 0.9 });
    expect(blue.setId).toBe('set-a');
    const green = v1.find((c) => c.filaments[0].key === 'acme||green|pla')!;
    expect(green.shared).toBeUndefined(); // only the newest fit's shared terms were stored: not guessed
    expect(green.provenance).toMatch(/not stored/);
  });

  it('a stamped id: entry maps to the set filament it belongs to (material from the set)', () => {
    const lib = {
      version: 2,
      entries: {},
      sets: {
        'set-a': {
          version: 2,
          entries: { 'id:f1': entry('Red', { id: 'id:f1' }) },
        },
      },
    };
    const m = migrateLegacy(
      { [KEYS.setup]: j(setup), [KEYS.library]: j(lib) },
      AT,
    );
    expect(m.state.calibrations[0].filaments[0].key).toBe('acme||red|petg');
  });

  it('quarantined fits and old shared entries are held, out of matching', () => {
    const lib = {
      version: 2,
      entries: { x: entry('Old') },
      quarantine: {
        entries: { 'q|v1': entry('Held') },
        shared: shared('2026-12-01T00:00:00.000Z'),
      },
    };
    const m = migrateLegacy({ [KEYS.library]: j(lib) }, AT);
    expect(m.state.calibrations).toHaveLength(2);
    expect(m.state.calibrations.every((c) => c.held)).toBe(true);
    expect(
      m.state.calibrations.find(
        (c) => c.filaments[0].key === 'acme||held|pla',
      )?.shared,
    ).toMatchObject({ rback: 0.9 });
  });

  it('slots: a calibration with identity is mapped by identity, one without is held, an estimate is skipped', () => {
    const ident = identityOf(custom.filaments.map((f) => ({ ...f })));
    const texts: LegacyTexts = {
      [KEYS.setup]: j(setup),
      [KEYS.calibration]: j(
        slot(2, {
          fittedAt: '2026-12-03T00:00:00.000Z',
          identity: ident,
          before: 5,
          after: 2,
          partial: true,
        }),
      ),
      [`${KEYS.calibrationSetPrefix}set-a`]: j(
        slot(2, { fittedAt: '2026-12-04T00:00:00.000Z', printer: 'bambu-p1s' }),
      ),
      [`${KEYS.calibrationSetPrefix}set-b`]: j(
        slot(2, { fittedAt: '2026-12-05T00:00:00.000Z', uncalibrated: true }),
      ),
    };
    const m = migrateLegacy(texts, AT);
    const mapped = m.state.calibrations.find((c) => !c.held)!;
    expect(mapped.filaments.map((f) => f.key)).toEqual([
      'acme||red|petg',
      '||plain|pla',
    ]);
    expect(mapped.summary).toEqual({ before: 5, after: 2, partial: true });
    expect(mapped.legacyTable?.order).toEqual(
      mapped.filaments.map((f) => f.key),
    );
    const held = m.state.calibrations.find((c) => c.held)!;
    expect(held.printerModel).toBe('bambu-p1s');
    expect(held.filaments.map((f) => f.key)).toEqual(['?slot|1', '?slot|2']);
    expect(m.report.skipped).toEqual([
      {
        where: `${KEYS.calibrationSetPrefix}set-b`,
        reason: 'an automatic estimate, not a calibration',
      },
    ]);
  });

  it('a slot and the library group it contains are one record', () => {
    const ident = identityOf([
      { brand: 'Acme', name: 'Red', hex: '#aa0000', td: 3 },
    ]);
    const e = entry('Red');
    const lib = {
      version: 2,
      entries: {},
      sets: {
        'set-a': {
          version: 2,
          entries: {
            a: { ...e, optics: { mut: [1, 1.5, 2], alb: [0.1, 0.6, 1.1] } },
          },
        },
      },
    };
    const texts = {
      [KEYS.setup]: j({
        ...setup,
        sets: [
          {
            ...custom,
            filaments: [
              { slot: 1, brand: 'Acme', name: 'Red', hex: '#aa0000', td: 3 },
            ],
          },
        ],
      }),
      [KEYS.library]: j(lib),
      [`${KEYS.calibrationSetPrefix}set-a`]: j(
        slot(1, { fittedAt: '2026-12-01T00:00:00.000Z', identity: ident }),
      ),
    };
    expect(migrateLegacy(texts, AT).state.calibrations).toHaveLength(1);
  });

  it('corrections: v2 by material, v1 and quarantine held by slot key', () => {
    const mid = (name: string, hex: string) => j(['Acme', name, hex, 3, null]);
    const v2 = {
      version: 2,
      sets: {
        b: {
          c: {
            lin: [0.1, 0.2, 0.3],
            parts: [
              [mid('Red', '#aa0000'), '0.5000'],
              [mid('Blue', '#0000aa'), '0.5000'],
            ],
          },
        },
      },
    };
    const m = migrateLegacy(
      {
        [KEYS.correctionsBySet]: j(v2),
        [KEYS.corrections]: j({
          observed: { '1+2@0.5/0.5': { lin: [0.4, 0.4, 0.4] } },
        }),
        [KEYS.correctionsQuarantine]: j({
          version: 1,
          observed: { '2@1': [0.2, 0.2, 0.2] },
        }),
      },
      AT,
    );
    const c = m.state.corrections!;
    expect(c).toHaveLength(3);
    expect(c.find((x) => x.parts)?.parts).toEqual([
      { key: 'acme||blue|pla', ratio: 0.5 },
      { key: 'acme||red|pla', ratio: 0.5 },
    ]);
    expect(
      c
        .filter((x) => x.held)
        .map((x) => x.slotKey)
        .sort(),
    ).toEqual(['1+2@0.5/0.5', '2@1']);
  });

  it('viewer light is read; printed cards with a wrong id are skipped', () => {
    const m = migrateLegacy(
      {
        [KEYS.viewerLight]: j({ id: 'no-such', dirs: {} }),
        [KEYS.printedCards]: j([
          { planId: 'x', plan: { nubs: [], strips: [] } },
        ]),
      },
      AT,
    );
    expect(m.state.prefs?.viewerLight).toMatchObject({ dirs: {} });
    expect(m.state.printedCards).toBeUndefined();
    expect(m.report.skipped[0].where).toBe(`${KEYS.printedCards}[0]`);
  });
});

describe('corrupt and partial data', () => {
  it('never throws, skips with a reason and still yields the built-in loadout', () => {
    const texts: LegacyTexts = {};
    for (const k of Object.values(KEYS)) texts[k] = '{nope';
    texts[`${KEYS.calibrationSetPrefix}z`] = '[]';
    const m = migrateLegacy(texts, AT);
    expect(m.report.skipped.length).toBeGreaterThan(5);
    expect(m.report.skipped.every((s) => s.reason)).toBe(true);
    expect(m.state.calibrations).toEqual([]);
    expect(m.state.loadouts.map((l) => l.id)).toEqual([BUILTIN_SET.id]);
  });
  it.each([
    [
      'wrong shapes',
      {
        [KEYS.setup]: j({ printers: [1], sets: [{ name: 3 }] }),
        [KEYS.library]: j({ entries: [] }),
        [KEYS.correctionsBySet]: j({ sets: { b: { c: 4 } } }),
        [KEYS.printedCards]: j({}),
      },
    ],
    [
      'bad optics',
      {
        [KEYS.calibration]: j(slot(2, {}, { mut: [[1, 2], [3]] })),
        [KEYS.library]: j({
          entries: {},
          sets: { s: { entries: { a: { name: 'x', optics: { mut: 1 } } } } },
        }),
      },
    ],
    [
      'identity of the wrong length',
      { [KEYS.calibration]: j(slot(2, { identity: '[["a","b"]]' })) },
    ],
  ])('%s', (_n, texts) => {
    expect(() => migrateLegacy(texts, AT)).not.toThrow();
  });
  it('an identity of the wrong length holds the slot instead of guessing', () => {
    const m = migrateLegacy(
      { [KEYS.calibration]: j(slot(2, { identity: '[["a","b"]]' })) },
      AT,
    );
    expect(m.state.calibrations[0].held).toBe(true);
  });
  it('nothing stored gives the built-in set and printer only', () => {
    const m = migrateLegacy({}, AT);
    expect(m.state.calibrations).toEqual([]);
    expect(m.state.printers.map((p) => p.id)).toEqual([P3C_ID]);
    expect(m.state.active).toBeUndefined();
  });
});

describe('idempotence and the validator', () => {
  const texts = (): LegacyTexts => ({
    [KEYS.setup]: j({
      printers: [],
      sets: [
        { id: 's', name: 'S', filaments: [{ name: 'Red', hex: '#aa0000' }] },
      ],
      printerId: 'bambu-p3c',
      setId: 's',
    }),
    [KEYS.calibration]: j(
      slot(5, { fittedAt: AT, identity: identityOf(BUILTIN_SET.filaments) }),
    ),
    [KEYS.library]: j({
      version: 2,
      entries: {},
      sets: {
        s: {
          version: 2,
          entries: {
            a: {
              id: '|red|#aa0000|',
              name: 'Red',
              hex: '#aa0000',
              optics: { mut: [1, 2, 3], alb: [1, 2, 3] },
              fittedAt: AT,
              source: 'calibration',
            },
          },
        },
      },
    }),
    [KEYS.viewerLight]: j({ id: 'colour-true', dirs: {} }),
  });
  it('migrating twice gives the same document, and it survives a JSON round trip through the validator', () => {
    const a = migrateLegacy(texts(), AT);
    expect(migrateLegacy(texts(), AT)).toEqual(a);
    const back = parseUserState(JSON.parse(j(a.state)));
    expect(back.problems).toEqual([]);
    expect(back.state).toEqual(JSON.parse(j(a.state)));
  });
  it('the validator drops bad items with a reason and refuses other documents', () => {
    const good = migrateLegacy(texts(), AT).state;
    const doc = {
      ...good,
      filaments: [...good.filaments, { key: 3 }, good.filaments[0]],
      loadouts: [...good.loadouts, { id: 'l', name: 'L', heads: ['nope'] }],
      calibrations: [{ id: 'c' }],
    };
    const r = parseUserState(doc);
    expect(r.state!.filaments).toHaveLength(good.filaments.length);
    expect(r.state!.calibrations).toEqual([]);
    expect(r.problems.map((p) => p.reason)).toEqual(
      expect.arrayContaining([
        'duplicate',
        'missing key, brand or colour',
        'names the unknown filament nope',
      ]),
    );
    for (const bad of [
      null,
      [],
      { app: 'p3c-recolor', kind: 'calibration' },
      { ...good, version: 2 },
      'x',
    ])
      expect(parseUserState(bad).state).toBeNull();
  });
});

describe('reading storage', () => {
  it('reads localStorage and IndexedDB-only calibration slots, writes nothing', async () => {
    const { stores } = installFakeIdb();
    mem.set(
      KEYS.setup,
      j({
        sets: [
          {
            id: 'big',
            name: 'Big',
            filaments: [{ name: 'Red', hex: '#aa0000' }],
          },
        ],
      }),
    );
    mem.set(
      KEYS.calibration,
      j(slot(5, { fittedAt: AT, identity: identityOf(BUILTIN_SET.filaments) })),
    );
    mem.set(LIGHT_KEY, j({ id: 'colour-true', dirs: {} }));
    const text = j(
      slot(1, {
        fittedAt: AT,
        identity: identityOf([{ name: 'Red', hex: '#aa0000' }]),
      }),
    );
    await idbPut('kv', `${KEYS.calibrationSetPrefix}big`, text);
    const before = [...mem.entries()];
    const texts = await readLegacyTexts();
    expect(texts[`${KEYS.calibrationSetPrefix}big`]).toBe(text);
    expect(Object.keys(texts)).toEqual(
      expect.arrayContaining([KEYS.setup, KEYS.calibration, KEYS.viewerLight]),
    );
    const m = await buildUserStateFromLegacy(new Date(AT));
    expect(m.state.calibrations.map((c) => c.setId).sort()).toEqual([
      'big',
      'cmykw',
    ]);
    expect([...mem.entries()]).toEqual(before);
    expect([...stores.get('kv')!.keys()]).toEqual([
      `${KEYS.calibrationSetPrefix}big`,
    ]);
  });
  it('saves and loads its own key, and an unreadable stored copy loads as nothing', () => {
    const s = migrateLegacy({}, AT).state;
    expect(saveUserState(s)).toBe(true);
    expect(loadUserState().state).toEqual(s);
    mem.set(KEYS.userState, '{nope');
    expect(loadUserState().state).toBeNull();
  });
});
