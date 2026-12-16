// S6 (synthetic validation of the coverage rules): the read stub that proves S6 reads only the Prusa fitting set files
// for its dev-set fixture, and the statistics of the pass rules (project/research/s6-prereg-2026-12-16.md).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ALLOWED, fsReader, repoRoot } from '../../sims/s3Data';
import {
  EIGHT,
  FIXTURES,
  S6_CONFIG,
  TRUTH_ARMS,
  binomCdf,
  binomInterval,
  chi2Cdf,
  chi2Interval,
  cpUpper,
  dev8Set,
  discrepancySd,
  sigmaOf,
  targetList,
  truthZ,
} from '../../sims/s6Lib';
import { PHOTO_SD_DE00 } from '../../src/lib/calibration/cardCoverage';

describe('the data S6 reads', () => {
  it('reads exactly the two allowed files of the Prusa fitting set, through the reader only', () => {
    const asked: string[] = [];
    const root = repoRoot();
    const set = dev8Set((p) => {
      asked.push(p);
      if (!ALLOWED.some((a) => p === join(root, a)))
        throw new Error(`S6 must not read ${p}`);
      return fsReader(p);
    });
    expect(asked.map((p) => p.slice(root.length + 1)).sort()).toEqual(
      [...ALLOWED].sort(),
    );
    expect(set).toHaveLength(8);
    expect(set.map((f) => f.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it('the source of S6 names no other data set and reads no file but through the reader', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '../../sims');
    const strip = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const forbidden =
      /holdout|locked\.json|ledger|check[-_ ]?print|model[-_ ]?test|\btk\b|tk[-_]|card-2026|sealed|data\/palette|reference\/samples|recipes\.json/i;
    for (const f of [
      's6Lib.ts',
      's6Stats.ts',
      's6_validate.sim.ts',
      's6_cov.sim.ts',
      's6_analyze.ts',
    ]) {
      const code = strip(readFileSync(join(dir, f), 'utf8'));
      expect(
        code.match(forbidden),
        `${f} names ${code.match(forbidden)}`,
      ).toBeNull();
    }
    // only the analysis reads files (its own shards, from the directory it is given); the libraries and sims read none
    for (const f of [
      's6Lib.ts',
      's6Stats.ts',
      's6_validate.sim.ts',
      's6_cov.sim.ts',
    ]) {
      const code = strip(readFileSync(join(dir, f), 'utf8'));
      expect(code).not.toMatch(/readFileSync|readFile\(|createReadStream/);
    }
  });
});

describe('the declared design', () => {
  it('truth sigma per channel of the arms: ln 2; the S3 v2 DL values; DL inflated by sqrt(LOO mean z^2)', () => {
    expect(TRUTH_ARMS).toEqual(['ln2', 'dl', 'dlinf', 'disc']);
    expect(sigmaOf('ln2')).toEqual([Math.LN2, Math.LN2, Math.LN2]);
    expect(sigmaOf('dl')).toEqual([0.424, 0.151, 0.689]);
    expect(sigmaOf('dlinf')[0]).toBeCloseTo(0.424 * Math.sqrt(2.13), 12);
    expect(sigmaOf('dlinf')[2]).toBeCloseTo(0.689 * Math.sqrt(4.05), 12);
    expect(sigmaOf('disc')).toEqual(sigmaOf('ln2'));
  });
  it('discrepancy rms is what remains of the development residual after the photo noise', () => {
    expect(discrepancySd() ** 2 + PHOTO_SD_DE00 ** 2).toBeCloseTo(
      S6_CONFIG.sigma0 ** 2,
      12,
    );
  });
  it('truth draws are deterministic, common to the truth arms, and truncated at zMax', () => {
    const a = truthZ('cmykw', 3, 5);
    expect(truthZ('cmykw', 3, 5)).toEqual(a);
    expect(truthZ('eight', 3, 5)).not.toEqual(a);
    for (const row of a)
      for (const z of row)
        expect(Math.abs(z)).toBeLessThanOrEqual(S6_CONFIG.zMax);
  });
  it('seeds: 900001 + 7919 k never meets the S5 development (11 + 1009 s) or acceptance (7001 + 1009 k) seeds', () => {
    const old = new Set<number>();
    for (let s = 0; s < 200; s++) {
      old.add(11 + 1009 * s);
      old.add(7001 + 1009 * s);
    }
    for (let k = 0; k < S6_CONFIG.covSets; k++)
      expect(old.has(S6_CONFIG.seedOf(k))).toBe(false);
  });
  it('target lists: fixed, no printed card recipe, at most 40, all of CMYKW', () => {
    const t5 = targetList(5, []);
    expect(t5).toHaveLength(10 * 2 + 10);
    expect(targetList(5, [])).toEqual(t5);
    const t8 = targetList(8, []);
    expect(t8).toHaveLength(40);
    expect(targetList(8, [])).toEqual(t8);
    const printed = [{ slots: [1, 2], ratios: [0.3, 0.7] }];
    expect(
      targetList(5, printed).some(
        (t) => t.slots[0] === 0 && t.slots[1] === 1 && t.ratios[0] === 0.3,
      ),
    ).toBe(false);
    expect(FIXTURES).toEqual(['cmykw', 'eight', 'dev8']);
    expect(EIGHT).toHaveLength(8);
  });
});

describe('statistics of the pass rules', () => {
  it('binomial cdf and the Clopper-Pearson bound: zero events in n trials give 1 - 0.05^(1/n); 299 pairs are needed for 0.01', () => {
    expect(binomCdf(2, 5, 0.5)).toBeCloseTo(0.5, 12);
    expect(cpUpper(0, 50)).toBeCloseTo(1 - 0.05 ** (1 / 50), 8);
    expect(cpUpper(0, 298)).toBeGreaterThan(0.01);
    expect(cpUpper(0, 299)).toBeLessThanOrEqual(0.01);
    expect(cpUpper(3, 100)).toBeGreaterThan(0.03);
  });
  it('binomial and chi-square acceptance intervals contain their mean and have the nominal coverage', () => {
    const [lo, hi] = binomInterval(100, 0.95);
    expect(lo).toBeLessThanOrEqual(95);
    expect(hi).toBeGreaterThanOrEqual(95);
    expect(
      binomCdf(hi, 100, 0.95) - binomCdf(lo - 1, 100, 0.95),
    ).toBeGreaterThanOrEqual(0.95);
    const [a, b] = chi2Interval(20);
    expect(a).toBeLessThan(20);
    expect(b).toBeGreaterThan(20);
    expect(a).toBeCloseTo(9.591, 2);
    expect(chi2Cdf(1, 3.841)).toBeCloseTo(0.95, 3);
    expect(b).toBeCloseTo(34.17, 1);
  });
});
