import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ITEM_META,
  buildPredictionConfig,
  gatherValues,
  predictionConfigFile,
  predictionConfigHash,
  predictionConfigRecord,
  validatePredictionConfigFile,
} from './predictionConfig';
import {
  BUILTIN_PROVENANCE,
  BUILTIN_PUBLISHED,
  FOGRA39_PROCESS_HEX,
} from './publishedFilaments';
import { DEFAULT_TD, MU_A, WHITE_LEVEL } from './filaments';
import { PREDICTION_CONFIG_SHA } from './predictionConfigId';
import { configVersions } from './release';

/** Paths of every leaf (number, string, boolean, null) of a value. */
function leaves(
  v: unknown,
  path: (string | number)[] = [],
): (string | number)[][] {
  if (Array.isArray(v)) return v.flatMap((x, i) => leaves(x, [...path, i]));
  if (v && typeof v === 'object')
    return Object.entries(v).flatMap(([k, x]) => leaves(x, [...path, k]));
  return [path];
}
function mutate(values: Record<string, unknown>, path: (string | number)[]) {
  const copy = JSON.parse(JSON.stringify(values)) as Record<string, unknown>;
  let o: any = copy;
  for (const p of path.slice(0, -1)) o = o[p];
  const last = path[path.length - 1];
  const x = o[last];
  o[last] =
    typeof x === 'number'
      ? x * 1.01 + 0.01
      : typeof x === 'boolean'
        ? !x
        : x === null
          ? 'x'
          : `${x}!`;
  return copy;
}

describe('prediction config manifest', () => {
  const base = gatherValues();
  const hash = predictionConfigHash(buildPredictionConfig(base));

  it('lists every item of the plan, with a state and the step that settles an open one', () => {
    const c = buildPredictionConfig();
    expect(Object.keys(c.items)).toEqual(Object.keys(ITEM_META));
    for (const [k, i] of Object.entries(c.items)) {
      expect(['frozen', 'open'], k).toContain(i.state);
      expect(i.state === 'open' ? i.settledBy : null, k).toBe(i.settledBy);
      if (i.state === 'open') expect(i.settledBy, k).toBeTruthy();
    }
    expect(Object.keys(base).sort()).toEqual(Object.keys(ITEM_META).sort());
  });

  it('has a stable hash and a canonical form: key order does not matter', () => {
    expect(predictionConfigHash(buildPredictionConfig(gatherValues()))).toBe(
      hash,
    );
    const reversed = Object.fromEntries(Object.entries(base).reverse());
    expect(predictionConfigHash(buildPredictionConfig(reversed))).toBe(hash);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changing any listed value changes the hash (every leaf, through the test seam)', () => {
    let n = 0;
    for (const [key, value] of Object.entries(base))
      for (const path of leaves(value)) {
        const mutated = mutate(base, [key, ...path]);
        expect(
          predictionConfigHash(buildPredictionConfig(mutated)),
          `${key}.${path.join('.')}`,
        ).not.toBe(hash);
        n++;
      }
    expect(n).toBeGreaterThan(150);
  });

  it('an item with a missing value, or a value without a state, is an error', () => {
    const { 'estimate.muPrior': _drop, ...rest } = base;
    expect(() => buildPredictionConfig(rest)).toThrow(/no value/);
    expect(() => buildPredictionConfig({ ...base, extra: 1 })).toThrow(
      /without a state/,
    );
  });

  it('reads the constants of the code, not copies', () => {
    const v = gatherValues() as Record<string, any>;
    expect(v['estimate.muPrior'].MU_A).toBe(MU_A);
    expect(v['estimate.defaultTd'].DEFAULT_TD).toBe(DEFAULT_TD);
    expect(v['estimate.whiteLevel'].WHITE_LEVEL).toBe(WHITE_LEVEL);
  });

  describe('a changed constant of the code moves the hash', () => {
    afterEach(() => {
      vi.doUnmock('./filaments');
      vi.doUnmock('./lightmodel/photonBudget');
      vi.resetModules();
    });
    it('MU_A in filaments.ts', async () => {
      vi.resetModules();
      vi.doMock('./filaments', async (orig) => ({
        ...(await orig<typeof import('./filaments')>()),
        MU_A: MU_A + 1,
      }));
      const m = await import('./predictionConfig');
      expect(m.predictionConfigHash(m.buildPredictionConfig())).not.toBe(hash);
    });
    it('MC_SHARE in photonBudget.ts', async () => {
      vi.resetModules();
      vi.doMock('./lightmodel/photonBudget', async (orig) => ({
        ...(await orig<typeof import('./lightmodel/photonBudget')>()),
        MC_SHARE: 0.5,
      }));
      const m = await import('./predictionConfig');
      expect(m.predictionConfigHash(m.buildPredictionConfig())).not.toBe(hash);
    });
  });

  it('the hash the build embeds (committed file) equals the hash the code gives', () => {
    expect(PREDICTION_CONFIG_SHA).toBe(hash);
    expect(configVersions().predictionConfig).toBe(hash);
  });

  it('the benchmark record carries the hash', () => {
    const r = predictionConfigRecord();
    expect(r.sha256).toBe(hash);
    expect(r.items).toBe(Object.keys(ITEM_META).length);
    expect(r.open).toEqual([]);
  });

  it('config v1: every item is frozen, and it carries the three search arms, coord the default', () => {
    for (const [k, i] of Object.entries(buildPredictionConfig().items))
      expect(i.state, k).toBe('frozen');
    expect(base['calibrated.search']).toMatchObject({
      arms: ['coord', 'lmeb', 'lmmap'],
      default: 'coord',
    });
  });

  it('the file validates against the schema, a broken one does not', () => {
    const f = predictionConfigFile();
    expect(validatePredictionConfigFile(f)).toEqual([]);
    expect(validatePredictionConfigFile({ ...f, schema: 'other' })).not.toEqual(
      [],
    );
    const items = {
      ...f.items,
      'estimate.muPrior': { ...f.items['estimate.muPrior'], state: 'maybe' },
    };
    expect(validatePredictionConfigFile({ ...f, items })).not.toEqual([]);
  });
});

describe('input provenance of the built-in set', () => {
  it('has one entry per filament, each field with an origin and evidence', () => {
    expect(BUILTIN_PROVENANCE).toHaveLength(BUILTIN_PUBLISHED.length);
    for (const p of BUILTIN_PROVENANCE) {
      for (const f of [p.hex, p.td]) {
        expect(f.what.length, p.name).toBeGreaterThan(10);
        expect(f.evidence.length, p.name).toBeGreaterThan(0);
      }
    }
  });
  it('a field recorded as a FOGRA39 solid is the FOGRA39 solid in use; none-published has no TD in use', () => {
    BUILTIN_PROVENANCE.forEach((p, i) => {
      if (p.hex.source === 'fogra39-process-solid')
        expect(BUILTIN_PUBLISHED[i].hex).toBe(FOGRA39_PROCESS_HEX[i]);
      if (p.td.source === 'none-published-in-use')
        expect(BUILTIN_PUBLISHED[i].td).toBeUndefined();
      else expect(BUILTIN_PUBLISHED[i].td).toBeDefined();
    });
  });
});
