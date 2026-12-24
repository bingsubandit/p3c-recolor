// The committed Dec 13 card scores reproduce at every commit: the scorer combines the photos by the rule frozen at
// registration (sims/lib/combineRegistered2026-12-13.ts), not by the app's evolving combine.ts. Compared as parsed
// JSON (the committed files are re-indented by the formatter, so bytes differ). Uses only the committed copies.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { scoreCard } from '../../sims/lib/cardScore';

const DIR = `${__dirname}/../../../project/test-prints/card-2026-12-13`;
const committed = (f: string) =>
  JSON.parse(readFileSync(`${DIR}/score/${f}`, 'utf8'));
// scores-dll.json recorded the sha256 of measured-e2c-bases-dll.json as it was before the formatter re-indented it
// (c5e72895...); the committed copy hashes differently, the values are the same. Only that one recorded hash is
// left out of the comparison; every score, every other hash and every key is compared.
const withoutRerunHash = (s: { hashes: Record<string, string> }) => {
  const { hashes, ...rest } = s;
  delete hashes['intake/measured-e2c-bases-dll.json'];
  return { hashes, ...rest };
};

describe('card scores of 2026-12-13', () => {
  it('scores.json (APC_0056, APC_0060) reproduces', () => {
    const { scores } = scoreCard({ dir: DIR });
    expect(JSON.parse(JSON.stringify(scores))).toEqual(
      committed('scores.json'),
    );
  });
  it('scores-dll.json (four photos, combos) reproduces', () => {
    const { scores } = scoreCard({
      dir: DIR,
      measuredFile: 'intake/measured-dll.json',
      rerunFile: 'intake/measured-e2c-bases-dll.json',
      combos: ['APC_0056.dng+APC_0060.dng', 'APC_0057.dng+APC_0059.dng'],
    });
    expect(withoutRerunHash(JSON.parse(JSON.stringify(scores)))).toEqual(
      withoutRerunHash(committed('scores-dll.json')),
    );
  });
});
