// Stage 3C gap G1: one material representation for a transparent filament, in a part and in a mix.
import { describe, expect, it } from 'vitest';
import {
  modelFromSet,
  muPrior,
  type FilamentSet,
  type SetFilament,
} from '../../src/lib/filaments';
import { genericShared } from '../../src/lib/genericOptics';
import { engineModel } from '../../src/lib/lightmodel/engine';
import {
  BACKGROUND_R,
  predictPart,
  transparentOptics,
} from '../../src/lib/lightmodel/v2/transparent';
import { predictObs } from '../../src/lib/lightmodel/v2/predict';
import type { ObsGeometry } from '../../src/lib/lightmodel/v2/types';
import { seeKey, seeThroughColor } from '../../src/lib/seeThrough';

const clear: SetFilament = {
  slot: 1,
  name: 'Clear',
  hex: '#F2F2F2',
  transparency: { kind: 'clear' },
};
const tint: SetFilament = {
  slot: 2,
  name: 'Tint',
  hex: '#3AA8C8',
  td: 6,
  transparency: { kind: 'tinted', attenuationMm: 4 },
};
const white: SetFilament = { slot: 3, name: 'White', hex: '#FFFFFF' };
const set = (filaments: SetFilament[]): FilamentSet => ({
  id: 'g1',
  name: 'g1',
  filaments,
});
const CHEAP = { photons: 300, iters: 6 };
const T = (kind: 'clear' | 'tinted') => ({ kind, thicknessMm: 2 }) as const;

const geom = (mm: number, layer: number): ObsGeometry => ({
  mode: 'top',
  theta: 0,
  psi: 0,
  depth: mm,
  layer,
  backing: { kind: 'lambert', r: BACKGROUND_R.white },
});

describe('transparentInit', () => {
  const s = set([clear, tint, white]);
  const a = modelFromSet(s, { ...CHEAP, transparentInit: 'A' });
  const b = modelFromSet(s, { ...CHEAP, transparentInit: 'B' });
  const dflt = modelFromSet(s, CHEAP);

  it('(iv) A reproduces transparentOptics exactly, fed with the filament hex', () => {
    const c = transparentOptics(
      { kind: 'clear', attenuationMm: undefined },
      clear.hex,
    );
    const t = transparentOptics({ kind: 'tinted', attenuationMm: 4 }, tint.hex);
    expect(a.filaments[0]).toEqual({ mut: c.mut, alb: c.alb });
    expect(a.filaments[1]).toEqual({ mut: t.mut, alb: t.alb });
  });
  it('(iv) B reproduces the optics of modelFromSet today (the default)', () => {
    expect(JSON.stringify(b)).toBe(JSON.stringify(dflt));
    expect(b.filaments[1].mut).toEqual(
      Array(3).fill(muPrior(tint.hex, tint.td)),
    );
  });
  it('A changes nothing for a filament without transparency', () => {
    expect(a.filaments[2]).toEqual(b.filaments[2]);
  });
  it('(ii) a filament with optics keeps them unchanged under A and B, also when it has transparency', () => {
    const optics = {
      mut: [0.9, 1.1, 1.3] as [number, number, number],
      alb: [0.5, 0.6, 0.7] as [number, number, number],
    };
    const own = set([{ ...tint, optics }, white]);
    for (const init of ['A', 'B'] as const) {
      const m = modelFromSet(own, { ...CHEAP, transparentInit: init });
      expect(m.filaments[0]).toEqual(optics);
      const v2 = engineModel(m);
      expect(v2.filaments[0].mut).toEqual(optics.mut);
      expect(v2.filaments[0].alb).toEqual(optics.alb);
      const p = predictPart(v2, T('tinted'), {
        photons: 400,
        seed: 3,
        slot: 1,
        thicknessMm: 2,
      });
      const q = predictObs(v2, { comps: [0], ratios: [1] }, geom(2, v2.layer), {
        photons: 400,
        seed: 3,
      });
      expect(p).toEqual(q);
    }
  });
});

describe('predictPart on the model', () => {
  const s = set([clear, tint, white]);
  for (const init of ['A', 'B'] as const) {
    const v2 = engineModel(
      modelFromSet(s, { ...CHEAP, transparentInit: init }),
    );
    for (const bg of ['white', 'black', 'backlit'] as const) {
      it(`(i) a one-filament part equals predictObs exactly (${init}, ${bg})`, () => {
        for (const slot of [1, 2]) {
          const p = predictPart(v2, T('clear'), {
            photons: 500,
            seed: 11,
            slot,
            thicknessMm: 2.5,
            background: bg,
          });
          const g: ObsGeometry = {
            ...geom(2.5, v2.layer),
            mode: bg === 'backlit' ? 'transmit' : 'top',
            backing:
              bg === 'backlit'
                ? { kind: 'escape' }
                : { kind: 'lambert', r: BACKGROUND_R[bg] },
          };
          const q = predictObs(v2, { comps: [slot - 1], ratios: [1] }, g, {
            photons: 500,
            seed: 11,
          });
          expect(p).toEqual(q);
        }
      });
    }
  }
  it('(v) the part uses model.ri', () => {
    const v2 = engineModel(modelFromSet(s, CHEAP));
    const other = { ...v2, ri: 0.3 };
    const o = { photons: 500, seed: 5, slot: 1, thicknessMm: 3 };
    const p = predictPart(v2, T('clear'), o);
    const p2 = predictPart(other, T('clear'), o);
    expect(p2).toEqual(
      predictObs(other, { comps: [0], ratios: [1] }, geom(3, other.layer), {
        photons: 500,
        seed: 5,
      }),
    );
    expect(p2.value).not.toEqual(p.value);
  });
  it('without a model the old call shape works and uses the given ri', () => {
    const o = { photons: 300, seed: 5, thicknessMm: 2 };
    const p = predictPart({ ri: 0.6 }, T('clear'), o);
    expect(p).toEqual(predictPart({ ri: 0.6 }, T('clear'), { ...o, slot: 1 }));
  });
});

describe('seeThrough on the model', () => {
  const s = set([clear, tint, white]);
  const m = modelFromSet(s, CHEAP);
  it('(v) without a model the generic derived ratio is used, not 0.6', () => {
    const c = seeThroughColor({ kind: 'clear' }, 2, clear);
    const p = predictPart(
      { ri: genericShared().ri },
      { kind: 'clear' },
      {
        photons: 500,
        thicknessMm: 2,
        background: 'white',
        fallbackHex: clear.hex,
      },
    );
    expect(c.lin).toEqual(p.value.map((v) => Math.min(1, Math.max(0, v))));
  });
  it('with a model the slot filament wins over the group tint', () => {
    const red = {
      kind: 'tinted' as const,
      tintHex: '#D02020',
      attenuationMm: 1,
    };
    const withModel = seeThroughColor(red, 2, tint, m);
    const noTint = seeThroughColor({ kind: 'tinted' }, 2, tint, m);
    expect(withModel).toEqual(noTint);
    expect(seeThroughColor(red, 2, tint).lin).not.toEqual(withModel.lin);
  });
  it('(vi) the cache key changes when the optics change, and not otherwise', () => {
    const k = seeKey({ kind: 'clear' }, 2, tint, m);
    expect(seeKey({ kind: 'clear' }, 2, tint, structuredClone(m))).toBe(k);
    const m2 = structuredClone(m);
    m2.filaments[1].mut[0] *= 1.5;
    expect(seeKey({ kind: 'clear' }, 2, tint, m2)).not.toBe(k);
    const m3 = structuredClone(m);
    m3.filaments[1].alb[2] -= 0.1;
    expect(seeKey({ kind: 'clear' }, 2, tint, m3)).not.toBe(k);
    const m4 = { ...structuredClone(m), ri: m.ri + 0.1 };
    expect(seeKey({ kind: 'clear' }, 2, tint, m4)).not.toBe(k);
    expect(seeKey({ kind: 'clear' }, 3, tint, m)).not.toBe(k);
  });
});
