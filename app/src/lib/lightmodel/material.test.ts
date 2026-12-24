import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { modelFromJson } from './model';
import {
  canonicalJson,
  modelFromSnapshot,
  muA,
  muS,
  sha256Hex,
  snapshotFromModel,
  snapshotFromModelV2,
} from './material';
import { engineModel } from './engine';
import { v1ToV2 } from './v2/model';

const prov = {
  kind: 'historical' as const,
  inputs: { hex: '#ffffff', td: 5, tdAssumed: false },
};
const model = modelFromJson(modelJson);

describe('sha256Hex', () => {
  it('equals node crypto on edge lengths', () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 1000]) {
      const t = 'aé'.repeat(n);
      expect(sha256Hex(t)).toBe(createHash('sha256').update(t).digest('hex'));
    }
  });
});

describe('MaterialSnapshot (1A M0)', () => {
  it('round-trips a v1 model exactly', () => {
    const s = snapshotFromModel(model, prov);
    expect(modelFromSnapshot(s)).toEqual(model);
    expect(s.schema).toBe('material-v1');
    expect(s.id).toMatch(/^[0-9a-f]{64}$/);
  });
  it('is immutable and does not alias the model', () => {
    const m = modelFromJson(modelJson);
    const s = snapshotFromModel(m, prov);
    m.filaments[0].mut[0] = 99;
    expect(s.materials[0].muT[0]).not.toBe(99);
    expect(() => {
      (s.materials[0].muT as unknown as number[])[0] = 1;
    }).toThrow();
    expect(() => {
      (s.shared as { ri: number }).ri = 1;
    }).toThrow();
  });
  it('id follows the optics and process, not the provenance', () => {
    const a = snapshotFromModel(model, prov);
    const b = snapshotFromModel(model, {
      ...prov,
      kind: 'user-fit',
      fitId: 'x',
    });
    expect(b.id).toBe(a.id);
    const m2 = modelFromJson(modelJson);
    m2.filaments[1].alb[2] += 1e-12;
    expect(snapshotFromModel(m2, prov).id).not.toBe(a.id);
    const m3 = modelFromJson(modelJson);
    m3.layer = 0.16;
    expect(snapshotFromModel(m3, prov).id).not.toBe(a.id);
    const m4 = modelFromJson(modelJson);
    m4.rback += 0.01;
    expect(snapshotFromModel(m4, prov).id).not.toBe(a.id);
  });
  it('derives mu_a and mu_s, and stores neither', () => {
    const e = snapshotFromModel(model, prov).materials[3];
    for (let c = 0; c < 3; c++) {
      expect(muA(e)[c] + muS(e)[c]).toBeCloseTo(e.muT[c], 12);
      expect(muS(e)[c]).toBe(e.muT[c] * e.albedo[c]);
    }
    expect(canonicalJson(e)).not.toMatch(/muA|muS/);
  });
  it('refuses non-finite values', () => {
    const m = modelFromJson(modelJson);
    m.filaments[0].mut[1] = Number.NaN;
    expect(() => snapshotFromModel(m, prov)).toThrow(/not finite/);
  });
  it('takes the plain-wall engine model and refuses what it cannot carry', () => {
    const plain = engineModel(model);
    expect(modelFromSnapshot(snapshotFromModelV2(plain, prov))).toEqual(model);
    const patch = v1ToV2(model); // blackModel 'patch'
    expect(() => snapshotFromModelV2(patch, prov)).toThrow(/black patch/);
    expect(() =>
      snapshotFromModelV2({ ...plain, deposit: 0.004 }, prov),
    ).toThrow(/deposit/);
    expect(() =>
      snapshotFromModelV2(
        { ...plain, black: { dK: 0.01, dC: 0, hW: 0, hC: 0 } },
        prov,
      ),
    ).toThrow(/black parameters/);
    expect(() =>
      snapshotFromModelV2({ ...plain, interior: { kind: 'cavity' } }, prov),
    ).toThrow(/interior/);
    const g = engineModel(model);
    g.filaments[0].g = 0.3;
    expect(() => snapshotFromModelV2(g, prov)).toThrow(/g/);
  });
});
