// Stage 3C G7, arrival-side window factor (viewFactor.ts `windowReach`, `arrivalWindowFactor`, `backlitT`) and the
// exit distribution of the adding-doubling oracle (`adExitDistribution`). No Monte Carlo: every check is deterministic.
import { describe, expect, it } from 'vitest';
import { adExitDistribution, adReturnExitDistribution, adValue } from './ad';
import {
  arrivalWindowFactor,
  backlitT,
  effectiveDiffuser,
  fPointToWindow,
  returnWindowFactor,
  windowReach,
  type DiffuserAperture,
} from './viewFactor';
import type { KernelInput } from './types';

const AP: DiffuserAperture = { window: 12, gap: 1.2 };

/** Brute force: the share of azimuths whose landing point (L cos phi, L sin phi) from `at` is inside the window. */
function brute(cosAir: number, ap: DiffuserAperture, nPhi = 400_000): number {
  const L = (ap.gap * Math.sqrt(1 - cosAir * cosAir)) / cosAir;
  const [px, py] = ap.at ?? [0, 0];
  const h = ap.window / 2;
  let inside = 0;
  for (let k = 0; k < nPhi; k++) {
    const phi = (2 * Math.PI * (k + 0.5)) / nPhi;
    const x = px + L * Math.cos(phi);
    const y = py + L * Math.sin(phi);
    if (Math.abs(x) < h && Math.abs(y) < h) inside++;
  }
  return inside / nPhi;
}

/** Lambert (cosine weighted) average of the reach over the hemisphere: 2 int reach(mu) mu dmu, midpoint rule. */
function lambertAverage(ap: DiffuserAperture, n = 20_000): number {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const mu = (i + 0.5) / n;
    s += 2 * mu * windowReach(mu, ap);
  }
  return s / n;
}

function scatterSlab(depth: number, n: number, psi = 0): KernelInput {
  return {
    geometry: {
      mode: 'transmit',
      theta: 0,
      psi,
      depth,
      layer: 0.2,
      backing: { kind: 'diffuser', r: 0 },
    },
    stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
    materials: {
      mut: Float64Array.of(3),
      alb: Float64Array.of(0.9),
      g: Float64Array.of(0),
    },
    ri: 0.5,
    photons: 1,
    seed: 1,
    lambertWeight: true,
    surface: { n },
  };
}

describe('windowReach (centre) against direct quadrature', () => {
  it('matches the azimuth quadrature at every polar angle, including both kinks', () => {
    // L = 1.2 tan(theta): window half side 6 gives s = 1 at L = 6 and s = 1/sqrt2 at L = 8.485
    for (const L of [0.5, 5.9, 6, 6.5, 7, 8, 8.4, 8.49, 9, 20, 200]) {
      const mu = 1 / Math.sqrt(1 + (L / AP.gap) ** 2);
      expect(windowReach(mu, AP), `L ${L}`).toBeCloseTo(brute(mu, AP), 4);
    }
  });
  it('gives back the Howell B-3 view factor for a Lambert exit distribution', () => {
    expect(lambertAverage(AP)).toBeCloseTo(fPointToWindow(12, 1.2), 3);
    const a2 = { window: 8, gap: 2.5 };
    expect(lambertAverage(a2)).toBeCloseTo(fPointToWindow(8, 2.5), 3);
  });
  it('off the centre it matches the brute force and the offset view factor', () => {
    const at: [number, number] = [2.5, -1];
    const ap = { ...AP, at };
    for (const mu of [0.2, 0.4, 0.6, 0.9])
      expect(windowReach(mu, ap), `mu ${mu}`).toBeCloseTo(brute(mu, ap), 2);
    expect(lambertAverage(ap, 4000)).toBeCloseTo(
      fPointToWindow(12, 1.2, 2.5, -1),
      2,
    );
  });
  it('is 1 for a normal ray and 0 for a grazing one', () => {
    expect(windowReach(1, AP)).toBe(1);
    expect(windowReach(1e-4, AP)).toBe(0);
    expect(windowReach(0, AP)).toBe(0);
  });
});

describe('arrivalWindowFactor of the oracle exit distribution', () => {
  const inp = scatterSlab(3, 1.57, 20);
  const exits = adExitDistribution(inp);

  it('the exit fluxes sum to T_s of the same input', () => {
    const ts = adValue(inp).diffuser!.ts;
    const sum = exits.flux.reduce((a, v) => a + v, 0);
    expect(sum).toBeCloseTo(ts, 10);
  });

  it('tends to 1 as the window grows, and is exactly 1 for a huge one', () => {
    const big = (w: number) =>
      arrivalWindowFactor(exits, { window: w, gap: 1.2 });
    expect(big(1e6)).toBe(1);
    expect(big(12)).toBeLessThan(1);
    expect(big(12)).toBeGreaterThan(0.5);
    let prev = 0;
    for (const w of [2, 4, 8, 12, 24, 48, 96, 400]) {
      const v = big(w);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }
    expect(1 - big(400)).toBeLessThan(1e-3);
  });

  it('matches the direct quadrature over the states and azimuths', () => {
    const direct =
      exits.flux.reduce((s, f, i) => s + f * brute(exits.cosAir[i], AP), 0) /
      exits.flux.reduce((s, f) => s + f, 0);
    expect(arrivalWindowFactor(exits, AP)).toBeCloseTo(direct, 4);
  });

  it('a Lambert-like exit (a thick, strongly scattering slab) gives about the view factor', () => {
    const thick = adExitDistribution({
      ...scatterSlab(30, 1.57),
      materials: {
        mut: Float64Array.of(8),
        alb: Float64Array.of(0.99),
        g: Float64Array.of(0),
      },
    });
    const phi = arrivalWindowFactor(thick, AP);
    // air-side exit of a diffuse slab is near cosine weighted: within a few percent of F
    expect(Math.abs(phi - fPointToWindow(12, 1.2))).toBeLessThan(0.03);
  });

  it('the reported T(r_d) with the factor at 1 is the earlier curve, unchanged', () => {
    const d = adValue({
      ...inp,
      geometry: { ...inp.geometry, backing: { kind: 'diffuser', r: 0.5 } },
    }).diffuser!;
    for (const rd of [0, 0.25, 0.5, 1]) {
      const e = effectiveDiffuser(rd, AP);
      expect(backlitT(d.ts, d.rs, rd, e.f)).toBe(d.ts / (1 - e.r * d.rs));
      expect(backlitT(d.ts, d.rs, rd, e.f, 1)).toBe(d.ts / (1 - e.r * d.rs));
    }
    const phi = arrivalWindowFactor(exits, AP);
    expect(backlitT(d.ts, d.rs, 0.5, 0.968, phi)).toBeCloseTo(
      phi * backlitT(d.ts, d.rs, 0.5, 0.968),
      14,
    );
  });
});

describe('return-leg window factor Phi_R (returnWindowFactor, adReturnExitDistribution)', () => {
  const spec = fPointToWindow(12, 2.4);
  const inp: KernelInput = {
    ...scatterSlab(3, 1.57, 20),
    geometry: {
      ...scatterSlab(3, 1.57, 20).geometry,
      backing: { kind: 'diffuser', r: 0, specular: spec },
    },
  };
  const exits = adReturnExitDistribution(inp);

  it('the exit fluxes and the specular share sum to R_s of the same input', () => {
    const rs = adValue(inp).diffuser!.rs;
    const sum = exits.flux.reduce((a, v) => a + v, 0);
    expect(sum + exits.specular).toBeCloseTo(rs, 10);
    expect(exits.specular).toBeGreaterThan(0);
  });

  it('tends to 1 as the window grows, exactly 1 for a huge one, and rises with the window', () => {
    const big = (w: number) =>
      returnWindowFactor(exits, { window: w, gap: 1.2 });
    expect(big(1e6)).toBe(1);
    expect(big(12)).toBeLessThan(1);
    expect(big(12)).toBeGreaterThan(0.5);
    let prev = 0;
    for (const w of [2, 4, 8, 12, 24, 48, 96, 400]) {
      const v = big(w);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }
    expect(1 - big(400)).toBeLessThan(1e-3);
  });

  it('matches the direct quadrature, the specular share counting as reach 1', () => {
    const num =
      exits.specular +
      exits.flux.reduce((s, f, i) => s + f * brute(exits.cosAir[i], AP), 0);
    const den = exits.specular + exits.flux.reduce((s, f) => s + f, 0);
    expect(returnWindowFactor(exits, AP)).toBeCloseTo(num / den, 4);
  });

  it('a Lambert-like return (a thick, strongly scattering slab) gives about the view factor', () => {
    const thick = adReturnExitDistribution({
      ...scatterSlab(30, 1.57),
      materials: {
        mut: Float64Array.of(8),
        alb: Float64Array.of(0.99),
        g: Float64Array.of(0),
      },
    });
    const phi = returnWindowFactor({ ...thick, specular: 0 }, AP);
    expect(Math.abs(phi - fPointToWindow(12, 1.2))).toBeLessThan(0.03);
  });

  it('without a surface the exit cosines are the nodes and the fluxes sum to R_s', () => {
    const plain: KernelInput = { ...scatterSlab(3, 1.57), surface: undefined };
    const e = adReturnExitDistribution(plain);
    expect(e.specular).toBe(0);
    expect(e.flux.reduce((a, v) => a + v, 0)).toBeCloseTo(
      adValue(plain).diffuser!.rs,
      10,
    );
  });

  it('Phi_R = 1 is bit-identical to the curve without it, and acts as a factor on the loop', () => {
    const d = adValue(inp).diffuser!;
    const phi = arrivalWindowFactor(adExitDistribution(inp), AP);
    for (const rd of [0, 0.25, 0.5, 1]) {
      const e = effectiveDiffuser(rd, AP);
      expect(backlitT(d.ts, d.rs, rd, e.f, phi, 1)).toBe(
        backlitT(d.ts, d.rs, rd, e.f, phi),
      );
      expect(backlitT(d.ts, d.rs, rd, e.f, 1, 1)).toBe(d.ts / (1 - e.r * d.rs));
    }
    // a smaller Phi_R lowers the loop gain and so T
    const pr = returnWindowFactor(exits, AP);
    expect(backlitT(d.ts, d.rs, 0.8, 0.968, phi, pr)).toBeLessThan(
      backlitT(d.ts, d.rs, 0.8, 0.968, phi),
    );
    expect(backlitT(d.ts, d.rs, 0.8, 0.968, phi, pr)).toBeCloseTo(
      (phi * d.ts) / (1 - 0.8 * 0.968 * pr * d.rs),
      14,
    );
  });
});
