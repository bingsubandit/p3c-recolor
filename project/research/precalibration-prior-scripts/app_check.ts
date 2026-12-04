import {
  filamentRoles,
  muFromTd,
} from '/home/claude/fs-app/app/src/lib/filaments';
import {
  invertChannel,
  predict,
  type Model,
} from '/home/claude/fs-app/app/src/lib/lightmodel/model';
import {
  deltaE00,
  linToLab,
  hexToLin,
} from '/home/claude/fs-app/app/src/lib/color';
import base from '/home/claude/fs-app/app/src/assets/model_cone.json';
import sets from './p3c_sets.json';
const PH = Number(process.argv[2] ?? 3000),
  mode = process.argv[3] ?? 'new';
const fil = [
  ['C', '#0086d6'],
  ['M', '#ec008c'],
  ['Y', '#f4ee2a'],
  ['K', '#0d110e', 0.7],
  ['W', '#ffffff', 5],
].map((f, i) => ({
  slot: i + 1,
  name: f[0] as string,
  hex: f[1] as string,
  td: f[2] as number | undefined,
}));
// proposed prior
const A = 3.06,
  TD_REF = 2.5,
  P = 0.4,
  Q = 0.375,
  OFF = 1.02;
const muNew = (hex: string, td?: number) => {
  const t = hexToLin(hex);
  const tmax = Math.max(...t);
  let mu =
    A *
    Math.pow((td && td > 0 ? td : TD_REF) / TD_REF, -P) *
    Math.pow(OFF - tmax, -Q);
  if (linToLab(t as any)[0] < 25)
    mu = Math.max(mu, 14 / (td && td > 0 ? td : 2.15));
  return Math.min(250, mu);
};
const roles = filamentRoles(fil);
const m: Model = {
  filaments: fil.map((f) => {
    const mu = mode === 'new' ? muNew(f.hex, f.td) : muFromTd(f.td);
    return { mut: [mu, mu, mu], alb: [0.9, 0.9, 0.9] };
  }),
  rback: base.rback,
  ri: base.ri,
  layer: base.layer,
  depth: base.depth,
  dark: roles.flatMap((r, i) => (r.dark ? [i] : [])),
  white: roles.flatMap((r, i) => (r.white ? [i] : [])),
} as Model;
fil.forEach((f, i) => {
  const t = hexToLin(f.hex).map((v) => Math.max(0.02, v * 0.85));
  for (let c = 0; c < 3; c++)
    m.filaments[i].alb[c] = invertChannel(m, i, c, t[c], PH, 7 + c, 14);
});
console.log(mode, 'mu', m.filaments.map((f) => f.mut[0].toFixed(2)).join(' '));
for (const [nm, mixes] of [
  ['CK', (sets as any).CK],
  ['MT', (sets as any).MT],
] as const) {
  const e = (mixes as any[])
    .map((mx) =>
      deltaE00(
        mx.lab,
        linToLab(
          predict(
            m,
            mx.hex.map((h: string) => (sets as any).H.indexOf(h)),
            mx.ratios,
            90,
            PH,
            7,
            true,
          ),
        ),
      ),
    )
    .sort((a, b) => a - b);
  const q = (p: number) => {
    const x = p * (e.length - 1),
      i = Math.floor(x);
    return e[i] + (e[Math.min(i + 1, e.length - 1)] - e[i]) * (x - i);
  };
  console.log(
    `${mode} photons ${PH} ${nm} median ${q(0.5).toFixed(2)} p90 ${q(0.9).toFixed(2)}`,
  );
}
