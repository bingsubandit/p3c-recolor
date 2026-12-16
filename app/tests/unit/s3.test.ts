// S3 (material-disjoint empirical-Bayes prior): statistics, fold construction, and the read stub that proves S3 reads
// only the Prusa fitting set (project/research/s3-prior-prereg-2026-12-16.md, "Data").
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED,
  foldRows,
  fsReader,
  loadS3Data,
  repoRoot,
} from '../../sims/s3Data';
import {
  clusterBootstrap,
  dersimonianLaird,
  quantile,
  rng,
  unweightedMoment,
} from '../../sims/s3Stats';

const normal = (r: () => number) =>
  Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

describe('moment estimators', () => {
  it('recover the shift and the between-material sd from heteroscedastic data', () => {
    const r = rng(7);
    const k = 4000;
    const b = 0.3;
    const tau = 0.5;
    const v = Array.from({ length: k }, () => 0.01 + 0.3 * r());
    const y = v.map((vi) => b + tau * normal(r) + Math.sqrt(vi) * normal(r));
    const dl = dersimonianLaird(y, v);
    expect(dl.b).toBeGreaterThan(b - 0.05);
    expect(dl.b).toBeLessThan(b + 0.05);
    expect(Math.sqrt(dl.tau2)).toBeGreaterThan(tau - 0.06);
    expect(Math.sqrt(dl.tau2)).toBeLessThan(tau + 0.06);
    const un = unweightedMoment(y, v);
    expect(Math.sqrt(un.tau2)).toBeGreaterThan(tau - 0.04);
    expect(Math.sqrt(un.tau2)).toBeLessThan(tau + 0.04);
  });
  it('equal variances: the DerSimonian-Laird tau^2 is the unweighted one', () => {
    const y = [0.1, 0.9, -0.4, 0.5, 0.2, -0.2];
    const v = y.map(() => 0.04);
    const dl = dersimonianLaird(y, v);
    const un = unweightedMoment(y, v);
    expect(dl.tau2).toBeCloseTo(un.tau2, 12);
    expect(dl.b).toBeCloseTo(un.b, 12);
  });
  it('truncates a negative moment value at zero and keeps the raw one', () => {
    const dl = dersimonianLaird([0.1, 0.12, 0.09, 0.11], [0.5, 0.5, 0.5, 0.5]);
    expect(dl.tau2).toBe(0);
    expect(dl.tau2Raw).toBeLessThan(0);
  });
});

describe('bootstrap', () => {
  it('is deterministic for a seed and resamples whole clusters', () => {
    const cluster = [0, 0, 1, 2, 2, 2];
    const a = clusterBootstrap(cluster, 50, 3, (it) => it.join(','));
    const b = clusterBootstrap(cluster, 50, 3, (it) => it.join(','));
    expect(a).toEqual(b);
    for (const s of a) {
      const items = s.split(',').map(Number);
      // a drawn cluster brings all its members: counts of 0 and 1 are equal, of 3, 4, 5 are equal
      const n = (i: number) => items.filter((x) => x === i).length;
      expect(n(0)).toBe(n(1));
      expect(n(3)).toBe(n(4));
      expect(n(4)).toBe(n(5));
    }
  });
  it('quantile interpolates', () =>
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5));
});

describe('the Prusa fitting set as S3 reads it', () => {
  it('reads exactly the two allowed files, through the reader only', () => {
    const asked: string[] = [];
    const root = repoRoot();
    const d = loadS3Data((p) => {
      asked.push(p);
      if (!ALLOWED.some((a) => p === join(root, a)))
        throw new Error(`S3 must not read ${p}`);
      return fsReader(p);
    }, root);
    expect(asked.map((p) => p.slice(root.length + 1)).sort()).toEqual(
      [...ALLOWED].sort(),
    );
    expect(d.materials).toHaveLength(24);
    expect(d.solos).toHaveLength(24);
    expect(d.mixes).toHaveLength(121);
    expect(d.materials.filter((m) => m.td !== undefined)).toHaveLength(20);
  });
  it('a reader that refuses a path stops S3 (the holdout file is not reachable)', () => {
    const root = repoRoot();
    expect(() =>
      loadS3Data((p) => {
        if (p.includes('holdout')) throw new Error('refused');
        return fsReader(p);
      }, root),
    ).not.toThrow();
  });
  it('the source of S3 names no other data set', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '../../sims');
    const files = [
      's3Data.ts',
      's3Stats.ts',
      's3_prior.sim.ts',
      's3_analyze.ts',
      's3v2Config.ts',
      's3v2Lib.ts',
      's3v2_prior.sim.ts',
      's3v2_profile.sim.ts',
      's3v2_analyze.ts',
    ];
    const strip = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const forbidden =
      /holdout|locked\.json|ledger|check[-_ ]?print|model[-_ ]?test|\btk\b|tk[-_]|card-2026|sealed|data\/palette|reference\/samples|recipes\.json/i;
    for (const f of files) {
      const code = strip(readFileSync(join(dir, f), 'utf8'));
      expect(
        code.match(forbidden),
        `${f} names ${code.match(forbidden)}`,
      ).toBeNull();
    }
    // the only file reads of the S3 code: s3Data.ts (the reader), s3_analyze.ts (its own shards and the config hash)
    for (const f of [
      's3Stats.ts',
      's3_prior.sim.ts',
      's3v2Config.ts',
      's3v2Lib.ts',
      's3v2_prior.sim.ts',
    ]) {
      const code = strip(readFileSync(join(dir, f), 'utf8'));
      expect(code).not.toMatch(/readFileSync|readFile\(|createReadStream/);
    }
    // v2 profile: its one file read is the shard of the first primary fit, from SIM_IN
    const prof = strip(readFileSync(join(dir, 's3v2_profile.sim.ts'), 'utf8'));
    const reads = prof.match(/readFileSync\([^)]*\)?[^)]*\)/g) ?? [];
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatch(/join\(\s*IN/);
  });
});

describe('leave-one-material-out folds', () => {
  const d = loadS3Data();
  it('remove every mix of the held-out material and nothing else', () => {
    for (const m of d.materials) {
      const { rows, free } = foldRows(d, m.index);
      expect(rows.some((r) => r.materials.includes(m.index))).toBe(false);
      const mixes = rows.filter((r) => r.materials.length > 1);
      expect(mixes).toHaveLength(
        d.mixes.filter((r) => !r.materials.includes(m.index)).length,
      );
      expect(free).not.toContain(m.index);
    }
  });
  it('drops an orphan (all its mixes contained the held-out material) with its solo', () => {
    const marble = d.materials.find((m) => m.name.includes('Marble Grey'))!;
    const white = d.materials.find((m) => m.name.includes('Pristine White'))!;
    const f = foldRows(d, white.index);
    expect(f.orphans).toEqual([marble.index]);
    expect(f.rows.some((r) => r.materials.includes(marble.index))).toBe(false);
  });
});
