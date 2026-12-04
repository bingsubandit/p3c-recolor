import { afterEach, describe, expect, it } from 'vitest';
import { hexToLin, linearToSrgb, type RGB } from '../color';
import { PRESETS, setRoles, type FilamentSet } from '../filaments';
import { BUILTIN_SET } from '../filaments';
import { defaultTable, resetTable, setTable, type Table } from '../optimizer';
import { chooseNorm, measureRow, type RowShot } from './measure';
import {
  LOW_CONTRAST_MESSAGE,
  MAX_NOISE_AMPLIFICATION,
  MIN_ABSOLUTE_CONTRAST,
  MIN_REFERENCE_CONTRAST,
  absoluteContrast,
  minAbsoluteContrast,
  chooseReferencePair,
  hasEnoughContrast,
  minReferenceContrast,
  noiseAmplification,
  referenceContrast,
  setNeedsPaper,
  setReferencePair,
} from './referenceContrast';
import { pinPlace } from './v3/pins';
import { measureV3 } from './v3/measure';
import { selectRecipes } from './v3/plate';
import {
  cmykwPlan,
  exactClicks,
  renderScene,
  sceneCamera,
  type Rgb,
} from './v3/synth';

const mk = (name: string, hexes: [string, string][]): FilamentSet => ({
  id: name,
  name,
  filaments: hexes.map(([n, hex], i) => ({ slot: i + 1, name: n, hex })),
});
const C: [string, string] = ['Cyan', '#0086D6'],
  M: [string, string] = ['Magenta', '#EC008C'],
  Y: [string, string] = ['Yellow', '#F4EE2A'],
  K: [string, string] = ['Black', '#000000'],
  W: [string, string] = ['White', '#FFFFFF'];
const SETS = {
  CMYKW: BUILTIN_SET,
  CMYW: mk('CMYW', [C, M, Y, W]),
  CMY: mk('CMY', [C, M, Y]),
  CMYK: mk('CMYK', [C, M, Y, K]),
  RGBKW: mk('RGBKW', [
    ['Red', '#D32F2F'],
    ['Green', '#2E9E4F'],
    ['Blue', '#1F4FBF'],
    K,
    W,
  ]),
};

/** Slots chosen by the v3 plate for a set (the active table carries the set's colours). */
function refsOf(set: FilamentSet): { k: number; w: number } {
  const t = JSON.parse(JSON.stringify(defaultTable)) as Table;
  t.filaments = set.filaments.map((f) => ({
    ...t.filaments[0],
    slot: f.slot,
    hex: f.hex,
  }));
  setTable(t);
  const sel = selectRecipes(
    set.filaments.map((f) => f.slot),
    setRoles(set),
  );
  return { k: sel.refK, w: sel.refW };
}
afterEach(() => resetTable());

describe('contrast and amplification maths', () => {
  it('derives the threshold from the stated amplification limit', () => {
    expect(MAX_NOISE_AMPLIFICATION).toBe(3);
    expect(MIN_REFERENCE_CONTRAST).toBeCloseTo(1 / 3, 12);
    expect(noiseAmplification(MIN_REFERENCE_CONTRAST)).toBeCloseTo(3, 12);
  });
  it('contrast is (W - K) / W per channel and amplification is 1 / c', () => {
    const c = referenceContrast([0.8, 0.5, 1], [0.2, 0.5, 0]);
    [0.75, 0, 1].forEach((v, i) => expect(c[i]).toBeCloseTo(v, 12));
    expect(noiseAmplification(1)).toBe(1);
    expect(noiseAmplification(0.25)).toBe(4);
    expect(noiseAmplification(0)).toBe(Infinity);
    expect(noiseAmplification(-0.2)).toBe(Infinity);
    expect(hasEnoughContrast([1, 1, 1], [0.02, 0.02, 0.02])).toBe(true);
    expect(hasEnoughContrast([0.9, 0.9, 0.9], [0.7, 0.7, 0.7])).toBe(false);
  });
  it('a sign flip in one channel fails the pair', () => {
    expect(minReferenceContrast([0.9, 0.5, 0.3], [0.1, 0.1, 0.6])).toBeLessThan(
      0,
    );
  });
  it('keeps the default pair when it has enough contrast', () => {
    const lins: RGB[] = [
      [0.9, 0.9, 0.9],
      [0.01, 0.01, 0.01],
      [0.3, 0.3, 0.3],
    ];
    expect(chooseReferencePair(lins, 1, 0).k).toBe(1);
  });
});

describe('v3 reference selection', () => {
  it('CMYKW and the shipped presets keep K = 4 and W = 5 / the roles', () => {
    expect(refsOf(SETS.CMYKW)).toEqual({ k: 4, w: 5 });
    expect(refsOf(SETS.CMYK).k).toBe(4);
    expect(refsOf(SETS.RGBKW)).toEqual({ k: 4, w: 5 });
    for (const p of PRESETS)
      if (p.filaments.some((f) => f.hex === '#000000'))
        expect(refsOf(p).k).toBe(
          p.filaments.findIndex((f) => f.hex === '#000000') + 1,
        );
  });
  it('a translucent-black (Mist) set and every preset keep their references and need no paper', () => {
    const mist = mk('mist', [
      C,
      M,
      Y,
      ['Mist Black', '#101010'],
      ['White', '#f5f5f5'],
    ]);
    expect(refsOf(mist)).toEqual({ k: 4, w: 5 });
    expect(setNeedsPaper(mist)).toBe(false);
    for (const p of PRESETS.filter((q) => q.filaments.length >= 5))
      expect(setNeedsPaper(p)).toBe(false);
  });
  it('CMYW: the white stays and the dark end is the colour with the largest minimum contrast', () => {
    const { k, w } = refsOf(SETS.CMYW);
    expect(w).toBe(4);
    const fs = SETS.CMYW.filaments;
    const score = (s: number) =>
      minAbsoluteContrast(hexToLin('#FFFFFF'), hexToLin(fs[s - 1].hex));
    const best = Math.max(score(1), score(2), score(3));
    expect(score(k)).toBe(best);
    // cyan is the best dark end but its blue (0.33) sits just under the fixed 1/3 limit
    expect(best).toBeGreaterThan(0.3);
    expect(best).toBeLessThan(MIN_ABSOLUTE_CONTRAST);
  });
  it('CMY: the pair with the largest minimum contrast beats the lightness pick', () => {
    const { k, w } = refsOf(SETS.CMY);
    const fs = SETS.CMY.filaments.map((f) => hexToLin(f.hex));
    const c = minAbsoluteContrast(fs[w - 1], fs[k - 1]);
    const lightnessPick = minAbsoluteContrast(fs[1], fs[0]);
    expect(c).toBeGreaterThan(lightnessPick);
    expect(k).not.toBe(w);
  });
  it('CMYK: yellow as the light reference passes relative but fails absolute contrast in blue', () => {
    const y = hexToLin(Y[1]),
      k = hexToLin(K[1]);
    expect(minReferenceContrast(y, k)).toBeGreaterThan(0.99);
    expect(minAbsoluteContrast(y, k)).toBeLessThan(0.05);
    expect(absoluteContrast(y, k)[2]).toBeLessThan(MIN_ABSOLUTE_CONTRAST);
    expect(refsOf(SETS.CMYK).k).toBe(4);
    expect(setReferencePair(SETS.CMYK)!.contrast).toBeLessThan(
      MIN_ABSOLUTE_CONTRAST,
    );
  });
  it('set-level helper: only sets without a usable reference need paper', () => {
    expect(setNeedsPaper(SETS.CMYKW)).toBe(false);
    expect(setNeedsPaper(SETS.CMYK)).toBe(true);
    expect(setNeedsPaper(SETS.RGBKW)).toBe(false);
    expect(setNeedsPaper(SETS.CMYW)).toBe(true);
    expect(setNeedsPaper(SETS.CMY)).toBe(true);
    expect(setReferencePair(mk('one', [C]))).toBeNull();
  });
  it('prints the contrast and amplification of each example set', () => {
    for (const [name, set] of Object.entries(SETS)) {
      const p = setReferencePair(set)!;
      const fs = set.filaments.map((f) => hexToLin(f.hex));
      console.log(
        `${name}: K=${p.k + 1} W=${p.w + 1} min absolute contrast ${p.contrast.toFixed(3)} amplification ${noiseAmplification(p.contrast).toFixed(2)}x; per channel ${absoluteContrast(fs[p.w], fs[p.k]).map((v) => v.toFixed(3)).join(' ')}`,
      );
    }
  });
});

describe('old plate chooseNorm', () => {
  const Wl: RGB = [0.5, 0.5, 0.5],
    Kl: RGB = [0.02, 0.02, 0.02],
    P: RGB = [0.6, 0.6, 0.6];
  // CMYW-like references: M as the "dark", W as the "light" (red contrast 0.27, below 1/3)
  const lowW: RGB = [0.9, 0.9, 0.9],
    lowK: RGB = [0.66, 0.0, 0.0];
  it('refuses when the references are too alike and no paper is marked', () => {
    const c = chooseNorm({ white: lowW, black: lowK });
    expect(c.method).toBeNull();
    expect(c.refusal).toBe('low-contrast');
  });
  it('uses the paper as the light reference when it is marked', () => {
    expect(chooseNorm({ white: lowW, black: lowK, paper: P }).method).toBe(
      'paper',
    );
  });
  it('a real black and white is unchanged', () => {
    expect(chooseNorm({ white: Wl, black: Kl }).method).toBe('kw');
  });
  it('measureRow throws the plain message on refusal', () => {
    const img = {
      width: 4,
      height: 4,
      data: new Uint8Array(4 * 4 * 4).fill(200),
    };
    const shot = {
      image: img,
      nubIndices: [0],
      centers: [{ x: 2, y: 2 }],
    } as unknown as RowShot;
    expect(() =>
      measureRow(shot, {
        white: { x: 1, y: 1 },
        black: { x: 3, y: 3 },
      } as never),
    ).toThrow();
    expect(LOW_CONTRAST_MESSAGE).toMatch(/Mark white paper/);
  });
});

describe('synthetic photo: amplification drops with the better pair', () => {
  const plan = cmykwPlan();
  const g = plan.geometry;
  const rng =
    (seed: number) =>
    () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
  /** std (over trials) of the two-point normalised value of a mid-level wall, red channel */
  function spread(kLin: RGB, wLin: RGB): number {
    const { cam, width, height } = sceneCamera(plan, 'F', { piece: 0 });
    const clicks = exactClicks(plan, 'F', cam, 0);
    const mid = kLin.map((k, c) => (k + wLin[c]) / 2) as RGB;
    const out: number[] = [];
    for (let t = 0; t < 6; t++) {
      const r = rng(1000 + t);
      const enc = (lin: RGB): Rgb => {
        // 1 % rms noise of the white level (uniform, deterministic)
        const n = (r() - 0.5) * Math.sqrt(12) * 0.01 * wLin[0];
        return lin.map((v) => 255 * linearToSrgb(Math.max(0, v + n))) as Rgb;
      };
      const image = renderScene(plan, 'F', cam, {
        piece: 0,
        width,
        height,
        colourOf: (reg) => {
          const m = /^F:pin:(\d+)$/.exec(reg.id);
          if (m) return enc(pinPlace(plan, +m[1]).colour === 'K' ? kLin : wLin);
          return reg.id === 'F:wall:0' ? enc(mid) : undefined;
        },
      });
      const m = measureV3(plan, { id: 'F', piece: 0, image, clicks });
      const pins = m.readings.filter((x) => x.id.startsWith('F:pinMid:'));
      const avg = (col: 'K' | 'W') => {
        const sel = pins.filter(
          (x) => pinPlace(plan, +x.id.split(':')[2]).colour === col,
        );
        return sel.reduce((s, x) => s + x.lin[0], 0) / sel.length;
      };
      const kk = avg('K'),
        ww = avg('W');
      const x = m.readings.find((q) => q.id === 'F:wall:0')!.lin[0];
      out.push((x - kk) / (ww - kk));
    }
    const mean = out.reduce((s, v) => s + v, 0) / out.length;
    return Math.sqrt(out.reduce((s, v) => s + (v - mean) ** 2, 0) / out.length);
  }
  it('the CMYW pair chosen by contrast has less noise than the lightness pair', () => {
    expect(g).toBeTruthy();
    const fs = SETS.CMYW.filaments.map((f) => hexToLin(f.hex));
    const chosen = refsOf(SETS.CMYW);
    const bad = spread(fs[1], fs[3]); // magenta as the dark end, white
    const good = spread(fs[chosen.k - 1], fs[chosen.w - 1]);
    console.log(
      `synthetic spread: lightness pair ${bad.toFixed(4)}, chosen pair ${good.toFixed(4)}`,
    );
    expect(good).toBeLessThan(bad);
  });
});
