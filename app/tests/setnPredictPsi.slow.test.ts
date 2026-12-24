// Set N stage 3B prediction sim, camera angle option: the default (psi 0) reproduces the frozen
// project/research/s3b-setN/predictions.json exactly (its sha256 is in SHA256SUMS next to it), and a nonzero angle
// changes the geometry (and the keys) without touching the frozen file. Reads no photo.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isNominal,
  mc,
  mcItems,
  mcKey,
  parts,
  plan,
  psiFromEnv,
  r5,
} from '../sims/setnPredictLib';

const dir = new URL('../../project/research/s3b-setN/', import.meta.url);
const raw = readFileSync(new URL('predictions.json', dir));
const frozen = JSON.parse(raw.toString('utf8')) as {
  photons: number;
  cells: {
    id: string;
    psi: number;
    theta: number;
    arms: { E45?: { Rx: number[]; RK: number[]; RW: number[] } };
  }[];
};

describe('predictions.json is the frozen file', () => {
  it('matches the hash in SHA256SUMS', () => {
    const sums = readFileSync(new URL('SHA256SUMS', dir), 'utf8');
    const hash = createHash('sha256').update(raw).digest('hex');
    expect(sums).toContain(`${hash}  predictions.json`);
  });
});

describe('PSI_F / PSI_T option', () => {
  it('defaults to 0 and parses numbers; rejects junk', () => {
    expect(psiFromEnv({})).toEqual({ psiF: 0, psiT: 0 });
    expect(isNominal(psiFromEnv({ PSI_F: '', PSI_T: '0' }))).toBe(true);
    expect(psiFromEnv({ PSI_F: '10', PSI_T: '5' })).toEqual({
      psiF: 10,
      psiT: 5,
    });
    expect(() => psiFromEnv({ PSI_F: 'x' })).toThrow();
  });

  it('the default plan has the frozen cells and angles; another angle changes the roof geometry and the item keys', () => {
    const nominal = plan();
    expect(nominal.map((o) => o.id)).toEqual(frozen.cells.map((c) => c.id));
    expect(nominal.map((o) => o.geometry.psi)).toEqual(
      frozen.cells.map((c) => c.psi),
    );
    const alt = plan({ psiF: 10, psiT: 5 });
    expect(alt.map((o) => o.id)).toEqual(nominal.map((o) => o.id));
    const roofs = (os: typeof nominal) =>
      os.filter((o) => o.feature === 'roofF' || o.feature === 'roofT');
    expect(
      roofs(alt).some(
        (o, i) => o.geometry.psi !== roofs(nominal)[i].geometry.psi,
      ),
    ).toBe(true);
    const keys = (psi: { psiF: number; psiT: number }) =>
      new Set(mcItems(psi).map(([r, g]) => mcKey(r, g)));
    const a = keys({ psiF: 0, psiT: 0 }),
      b = keys({ psiF: 10, psiT: 5 });
    expect([...b].some((k) => !a.has(k))).toBe(true);
  });

  it('psi 0 reproduces the frozen E45 items exactly (2 items, 200000 photons, seeds 7 and 13)', () => {
    expect(frozen.photons).toBe(200000);
    const items = plan().filter((o) => o.feature !== 'top');
    const pick = [items[0], items[items.length - 1]];
    for (const o of pick) {
      const cell = frozen.cells.find((c) => c.id === o.id)!;
      const [x] = parts(o);
      const got = mc(x[0], x[1], frozen.photons).map(r5);
      expect(got).toEqual(cell.arms.E45!.Rx);
    }
  }, 900_000);
});
