// 0B-C: nothing the app bundle can reach imports the owner's fitted table or model. Tests, benchmarks, sims and
// src/lib/historical/ownerFit.ts itself may. (The built bundle is also grepped after `npm run build`.)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..', 'src');
function walk(d: string): string[] {
  return readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const isTest = (p: string) => /\.(test|bench|slow\.test)\.tsx?$/.test(p);

describe('app code does not import the owner fit', () => {
  it('no app module imports recipes.json, model_cone.json or historical/', () => {
    const bad = walk(SRC)
      .filter((p) => /\.tsx?$/.test(p))
      .filter(
        (p) => !isTest(p) && !p.includes(join('src', 'lib', 'historical')),
      )
      .filter((p) =>
        /(recipes\.json|model_cone\.json|historical\/ownerFit)/.test(
          readFileSync(p, 'utf8')
            .split('\n')
            .filter((l) =>
              /^\s*(import|export)\b.*from|^\s*import\s+['"]/.test(l),
            )
            .join('\n'),
        ),
      )
      .map((p) => relative(SRC, p));
    expect(bad).toEqual([]);
  });
});
