import { modelFromSet } from '/home/claude/fs-app/app/src/lib/filaments';
import { predict } from '/home/claude/fs-app/app/src/lib/lightmodel/model';
import { deltaE00, linToLab } from '/home/claude/fs-app/app/src/lib/color';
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
const fil = [
  ['C', '#0086D6'],
  ['M', '#EC008C'],
  ['Y', '#F4EE2A'],
  ['K', '#0d110e', 0.7],
  ['W', '#ffffff', 5],
].map((f, i) => ({
  slot: i + 1,
  name: f[0] as string,
  hex: f[1] as string,
  td: f[2] as number | undefined,
}));
const m = modelFromSet(
  { id: 'x', name: 'x', filaments: fil },
  { photons: 3000 },
);
console.log(JSON.stringify(m.filaments), m.dark, m.white);
const v: number[] = [];
const s: string[] = [];
for (const k of Object.keys(meas)) {
  const p = linToLab(
    predict(
      m,
      mix[k].map((x) => x[0]),
      mix[k].map((x) => x[1]),
      90,
      3000,
      7,
      true,
    ),
  );
  const e = deltaE00(meas[k] as any, p);
  v.push(e);
  s.push(`${k}:${e.toFixed(0)}`);
}
v.sort((a, b) => a - b);
console.log('app CK median', v[5].toFixed(1), s.join(' '));
