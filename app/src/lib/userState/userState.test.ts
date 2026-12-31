import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { slotFits, type StoredTexts } from '../calibration/slotFits';
import { legacySet, SETUP_VERSION } from '../defaultSets';
import { BUILTIN_SET } from '../filaments';
import { P3C_ID } from '../printers';
import { KEYS, idbPut } from '../state/storage';
import { LIGHT_KEY } from '../viewerLightPrefs';
import { filamentKey, identityOfLegacy } from './identity';
import { userStateOfTexts } from './stored';
import { parseUserState } from './schema';
import {
  buildUserState,
  loadUserState,
  readStoredTexts,
  saveUserState,
} from './store';
import { installMemStorage } from '../../../tests/helpers/memStorage';

const mem = installMemStorage({ enumerable: true });
beforeEach(() => mem.clear());
afterEach(() => removeFakeIdb());

const AT = '2026-12-21T00:00:00.000Z';
const BUILTIN_KEYS = BUILTIN_SET.filaments.map((f) =>
  filamentKey(identityOfLegacy(f)),
);
const j = JSON.stringify;
/** A stored setup that lists the set of the particular spools, whose calibration has the key of its own. */
const SPOOLS = j({ v: SETUP_VERSION, sets: [legacySet()] });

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
    'maps to the built-in identities',
    () => {
      const text = readFileSync(ownerFile, 'utf8');
      const m = slotFits({
        [KEYS.setup]: SPOOLS,
        [KEYS.calibration]: text,
      });
      expect(m.skipped).toEqual([]);
      expect(m.fits.map((f) => f.optics.key)).toEqual(BUILTIN_KEYS);
      expect(m.fits.every((f) => f.meta.printerModel === P3C_ID)).toBe(true);
      expect(m.fits[0].meta.source).toBe('import');
    },
  );
});

describe('stored shapes', () => {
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
    v: SETUP_VERSION,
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
    const m = userStateOfTexts({ [KEYS.setup]: j(setup) }, AT);
    const s = m.state;
    expect(s.printers.map((p) => p.id)).toEqual(['bambu-p3c', 'p-x'].sort());
    expect(s.printers.find((p) => p.id === 'p-x')).toMatchObject({
      heads: 4,
      modelId: 'bambu-p1s',
    });
    expect(s.printers.find((p) => p.id === 'p-x')).not.toHaveProperty(
      'slotRoles',
    );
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

  it('slots: a calibration is mapped by identity, one that names none and an estimate are skipped', () => {
    const ident = identityOf(custom.filaments.map((f) => ({ ...f })));
    const sets = ['set-a', 'set-b', 'set-c'].map((id) => ({ ...custom, id }));
    const m = slotFits({
      [KEYS.setup]: j({ ...setup, sets }),
      [`${KEYS.calibrationSetPrefix}set-a`]: j(
        slot(2, {
          fittedAt: '2026-12-03T00:00:00.000Z',
          identity: ident,
          before: 5,
          after: 2,
        }),
      ),
      [`${KEYS.calibrationSetPrefix}set-b`]: j(
        slot(2, { fittedAt: '2026-12-05T00:00:00.000Z', uncalibrated: true }),
      ),
      [`${KEYS.calibrationSetPrefix}set-c`]: j(
        slot(2, { identity: '[["a","b"]]' }),
      ),
    });
    expect(m.fits.map((f) => f.optics.key)).toEqual([
      'acme||red|petg',
      '||plain|pla',
    ]);
    expect(m.fits[0].meta.summary).toEqual({ before: 5, after: 2 });
    expect(m.skipped).toEqual([
      {
        where: `${KEYS.calibrationSetPrefix}set-b`,
        reason: 'an automatic estimate, not a calibration',
      },
      {
        where: `${KEYS.calibrationSetPrefix}set-c`,
        reason: 'does not say which filaments it is for',
      },
    ]);
  });

  it('corrections by material are read', () => {
    const v2 = {
      version: 2,
      sets: {
        b: {
          c: {
            lin: [0.1, 0.2, 0.3],
            parts: [
              ['acme||red|pla', '0.5000'],
              ['acme||blue|pla', '0.5000'],
            ],
          },
        },
      },
    };
    const m = userStateOfTexts({ [KEYS.correctionsBySet]: j(v2) }, AT);
    expect(m.state.corrections).toMatchObject([
      {
        parts: [
          { key: 'acme||blue|pla', ratio: 0.5 },
          { key: 'acme||red|pla', ratio: 0.5 },
        ],
      },
    ]);
  });

  it('viewer light is read; printed cards with a wrong id are skipped', () => {
    const m = userStateOfTexts(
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
    expect(m.skipped[0].where).toBe(`${KEYS.printedCards}[0]`);
  });
});

describe('corrupt and partial data', () => {
  it('never throws, skips with a reason and still yields the default loadout', () => {
    const texts: StoredTexts = {};
    for (const k of Object.values(KEYS)) texts[k] = '{nope';
    const m = userStateOfTexts(texts, AT);
    expect(m.skipped.length).toBeGreaterThan(3);
    expect(m.skipped.every((s) => s.reason)).toBe(true);
    expect(m.state.calibrations).toEqual([]);
    expect(m.state.loadouts.map((l) => l.id)).toEqual(['cmykw-generic']);
  });
  it.each([
    [
      'wrong shapes',
      {
        [KEYS.setup]: j({
          v: SETUP_VERSION,
          printers: [1],
          sets: [{ name: 3 }],
        }),
        [KEYS.correctionsBySet]: j({ sets: { b: { c: 4 } } }),
        [KEYS.printedCards]: j({}),
      },
    ],
    [
      'bad optics',
      {
        [KEYS.setup]: SPOOLS,
        [KEYS.calibration]: j(slot(2, {}, { mut: [[1, 2], [3]] })),
      },
    ],
  ])('%s', (_n, texts) => {
    expect(() => userStateOfTexts(texts, AT)).not.toThrow();
    expect(() => slotFits(texts)).not.toThrow();
  });
  it('nothing stored gives the built-in set and printer only', () => {
    const m = userStateOfTexts({}, AT);
    expect(m.state.calibrations).toEqual([]);
    expect(m.state.printers.map((p) => p.id)).toEqual([P3C_ID]);
    expect(m.state.active).toBeUndefined();
  });
});

describe('idempotence and the validator', () => {
  const texts = (): StoredTexts => ({
    [KEYS.setup]: j({
      v: SETUP_VERSION,
      printers: [],
      sets: [
        { id: 's', name: 'S', filaments: [{ name: 'Red', hex: '#aa0000' }] },
      ],
      printerId: 'bambu-p3c',
      setId: 's',
    }),
    [KEYS.viewerLight]: j({ id: 'colour-true', dirs: {} }),
  });
  it('reading twice gives the same document, and it survives a JSON round trip through the validator', () => {
    const a = userStateOfTexts(texts(), AT);
    expect(userStateOfTexts(texts(), AT)).toEqual(a);
    const back = parseUserState(JSON.parse(j(a.state)));
    expect(back.problems).toEqual([]);
    expect(back.state).toEqual(JSON.parse(j(a.state)));
  });
  it('the validator drops bad items with a reason and refuses other documents', () => {
    const good = userStateOfTexts(texts(), AT).state;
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
        v: SETUP_VERSION,
        sets: [
          legacySet(),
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
    const texts = await readStoredTexts();
    expect(texts[`${KEYS.calibrationSetPrefix}big`]).toBe(text);
    expect(Object.keys(texts)).toEqual(
      expect.arrayContaining([KEYS.setup, KEYS.calibration, KEYS.viewerLight]),
    );
    const m = await buildUserState(new Date(AT));
    // both slots' filaments, from either storage
    expect(
      m.state.calibrations.flatMap((c) => c.filaments.map((f) => f.key)),
    ).toEqual(
      expect.arrayContaining([
        '||red|pla',
        'snapmaker|translucent|cyan|pla',
        'bambu|basic|jade white|pla',
      ]),
    );
    expect([...mem.entries()]).toEqual(before);
    expect([...stores.get('kv')!.keys()]).toEqual([
      `${KEYS.calibrationSetPrefix}big`,
    ]);
  });
  it('saves and loads its own key, and an unreadable stored copy loads as nothing', () => {
    const s = userStateOfTexts({}, AT).state;
    expect(saveUserState(s)).toBe(true);
    expect(loadUserState().state).toEqual(s);
    mem.set(KEYS.userState, '{nope');
    expect(loadUserState().state).toBeNull();
  });
});
