import { readFileSync, statSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildFixtures } from '../fixtures/build';
import { FIXTURE_DIR } from '../helpers';

/** Zip entries as name -> text (zip bytes can differ between JSZip builds). */
async function entries(b: Uint8Array): Promise<Record<string, string>> {
  const z = await JSZip.loadAsync(b);
  const out: Record<string, string> = {};
  for (const n of Object.keys(z.files)
    .sort()
    .filter((n) => !z.files[n].dir))
    out[n] = await z.file(n)!.async('string');
  return out;
}

describe('checked-in fixtures', () => {
  it('match the generator (run `npm run fixtures` after changing it) and stay tiny', async () => {
    const fx = await buildFixtures();
    expect(fx.length).toBeGreaterThanOrEqual(9);
    for (const f of fx) {
      const p = FIXTURE_DIR + f.name;
      expect(statSync(p).size, f.name).toBeLessThan(50_000);
      const disk = new Uint8Array(readFileSync(p));
      if (f.name.endsWith('.3mf'))
        expect(await entries(disk), f.name).toEqual(await entries(f.data));
      else
        expect(Buffer.from(disk).equals(Buffer.from(f.data)), f.name).toBe(
          true,
        );
    }
  });
});
