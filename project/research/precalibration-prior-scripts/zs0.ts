import {
  modelFromJson,
  predict,
  invertAlbedo,
  type Model,
} from '/home/claude/fs-app/app/src/lib/lightmodel/model';
import base from '/home/claude/fs-app/app/src/assets/model_cone.json';
import {
  deltaE00,
  linToLab,
  hexToLab,
} from '/home/claude/fs-app/app/src/lib/color';
const C = 14; // mu_t * TD, fitted on Prusa's fitting-set filaments
const DEFAULT_TD = 2.15; // median PLA TD in HueForge library
const lin = (h: string) =>
  [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
const meas: Record<string, number[]> = {
  Sky: [81, -13, -13],
  Pink: [73, 27, -6],
  Orange: [58, 36, 52],
  Leaf: [65, -36, 56],
  Purple: [38, 24, -31],
  Brown: [49, 11, 29],
  Olive: [59, -7, 42],
  Navy: [26, -2, -5],
  Forest: [30, -9, 7],
  Peach: [74, 12, 43],
  Teal: [58, -40, 33],
};
const mix: Record<string, [number, number][]> = {
  Sky: [
    [0, 0.25],
    [4, 0.75],
  ],
  Pink: [
    [1, 0.2],
    [4, 0.8],
  ],
  Orange: [
    [1, 0.3],
    [2, 0.7],
  ],
  Leaf: [
    [0, 0.35],
    [2, 0.65],
  ],
  Purple: [
    [0, 0.4],
    [1, 0.6],
  ],
  Brown: [
    [0, 0.15],
    [1, 0.35],
    [2, 0.5],
  ],
  Olive: [
    [0, 0.2],
    [1, 0.1],
    [2, 0.7],
  ],
  Navy: [
    [0, 0.85],
    [1, 0.1],
    [3, 0.05],
  ],
  Forest: [
    [0, 0.55],
    [2, 0.4],
    [3, 0.05],
  ],
  Peach: [
    [1, 0.1],
    [2, 0.3],
    [4, 0.6],
  ],
  Teal: [
    [0, 0.8],
    [2, 0.2],
  ],
};
const hex = ['#0086D6', '#EC008C', '#F4EE2A', '#0d110e', '#ffffff']; // CMY nominal; K Overture PLA, W Bambu Basic (HueForge library)
const variants: Record<string, (number | null)[]> = {
  'TD known for K,W; CMY default': [null, null, null, 0.7, 5],
  'all default TD': [null, null, null, null, null],
};
const PH = 20000;
for (const [name, tds] of Object.entries(variants))
  for (const scale of [1, 0.9]) {
    const m: Model = modelFromJson(base as any);
    m.measuredBase = undefined;
    tds.forEach((td, i) => {
      const mu = C / (td ?? DEFAULT_TD);
      m.filaments[i].mut = [mu, mu, mu];
    });
    hex.forEach((h, i) => {
      const t = lin(h).map((x) => Math.min(0.97, Math.max(1e-4, x * scale)));
      m.filaments[i].alb = invertAlbedo(m, i, t, PH);
    });
    const es: string[] = [];
    const v: number[] = [];
    for (const k of Object.keys(meas)) {
      const sl = mix[k].map((x) => x[0]),
        r = mix[k].map((x) => x[1]);
      const p = linToLab(predict(m, sl, r, 90, PH, 7, false));
      const e = deltaE00(meas[k] as any, p);
      v.push(e);
      es.push(`${k}:${e.toFixed(0)}`);
    }
    v.sort((a, b) => a - b);
    console.log(
      `${name}, hex x${scale}: median ${v[5].toFixed(1)} | ${es.join(' ')}`,
    );
  }
