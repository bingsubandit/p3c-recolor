import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const SRC = resolve(__dirname, '../..');
/** Modules that may never be reachable from the target build: the predictor side of the app. */
const FORBIDDEN =
  /(^|\/)(lightmodel\/|filaments\.ts$|sets\.ts$|optimizer\.ts$|store\.ts$|historical\/|printers\.ts$|printers\/|gamut\.ts$|threemf\/|combine\.ts$)/;

function resolveImport(from: string, spec: string): string | undefined {
  const base = resolve(dirname(from), spec);
  for (const c of [
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    base,
  ] as const)
    if (existsSync(c) && statSync(c).isFile()) return c;
  return undefined;
}

/** Runtime imports (not `import type`) of relative modules, followed transitively; node: and package imports are leaves. */
function walk(entry: string): Map<string, string | null> {
  const seen = new Map<string, string | null>();
  const queue: [string, string | null][] = [[entry, null]];
  while (queue.length) {
    const [f, via] = queue.shift()!;
    if (seen.has(f)) continue;
    seen.set(f, via);
    const text = readFileSync(f, 'utf8');
    const re = /^(?:import|export)\s+(type\s+)?[^;]*?from\s+'(\.[^']+)'/gms;
    for (const m of text.matchAll(re)) {
      if (m[1]) continue;
      const r = resolveImport(f, m[2].replace(/\?.*$/, ''));
      if (r) queue.push([r, f]);
      else throw new Error(`${relative(SRC, f)}: cannot resolve ${m[2]}`);
    }
    for (const m of text.matchAll(/(?:^|\s)import\s+'(\.[^']+)'/g)) {
      const r = resolveImport(f, m[1]);
      if (r) queue.push([r, f]);
    }
  }
  return seen;
}

const chain = (seen: Map<string, string | null>, f: string): string => {
  const c: string[] = [];
  for (let x: string | null | undefined = f; x; x = seen.get(x))
    c.unshift(relative(SRC, x));
  return c.join(' -> ');
};

describe('the target build and the scorer import no predictor code', () => {
  for (const entry of [
    'lib/benchmark/targets.ts',
    'lib/benchmark/targetsV2.ts',
    'lib/benchmark/intake.ts',
    'lib/benchmark/registrationCache.ts',
    'lib/benchmark/score.ts',
    'lib/benchmark/photoSession.ts',
  ])
    it(`${entry}: no light model, filament, set, optimizer, printer, store, historical or combine module, directly or transitively`, () => {
      const seen = walk(resolve(SRC, entry));
      const bad = [...seen.keys()]
        .filter((f) => FORBIDDEN.test(relative(SRC, f)))
        .map((f) => chain(seen, f));
      expect(bad).toEqual([]);
      // the walk is real: it reaches the measurement and the decoder
      if (entry.endsWith('intake.ts')) {
        const names = [...seen.keys()].map((f) => relative(SRC, f));
        expect(names).toContain('lib/calibration/cardMeasure.ts');
        expect(names).toContain('lib/calibration/raw/dng.ts');
      }
    });

  it('the walker would catch a predictor import (positive control)', () => {
    const seen = walk(resolve(SRC, 'lib/calibration/referenceContrast.ts'));
    const bad = [...seen.keys()].filter((f) =>
      FORBIDDEN.test(relative(SRC, f)),
    );
    expect(bad.length).toBeGreaterThan(0);
  });

  it('targets.ts takes no model or bases: its source has no such parameter or import', () => {
    const t = readFileSync(resolve(SRC, 'lib/benchmark/targets.ts'), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n');
    expect(t).not.toMatch(/whiteBase|blackBase|fitInput|\.lin\b/);
  });
});
