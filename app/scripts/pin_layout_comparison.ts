// Pin layout comparison (research/pin-layout-comparison.md): renders the F and T photos of both row pieces of the plate
// with the WS6 renderer for each pin layout under a set of photographic conditions, measures them with measureV3 and
// the pin references of the observation builder (measure.pinReference), and compares the reference-normalised
// patch readings with truth. Run it through a throwaway vitest file (see pinLayoutComparison.test.ts for the quick
// version): `await runComparison({...})` returns the results; the full run takes about 15 minutes.
//
// Normalised reading of a patch: q = (s - K) / (W - K) per channel, with s the patch's raw reading and K, W the
// interpolated black and white pin readings of the same height and orientation. It is mapped back to a colour with the
// pins' TRUE colours (recon = Kt + q (Wt - Kt)) and compared with the patch's true colour in dE00: the error of a
// patch reading after the plate's own references have removed the light.
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { layoutBoxes, PIN_OF } from '../src/lib/calibration/v3/layout';
import { measureV3, pinReference } from '../src/lib/calibration/v3/measure';
import { pieceFrame } from '../src/lib/calibration/v3/synth';
import type { PinLayout, PlateV3Plan } from '../src/lib/calibration/v3/types';
import {
  cmykwPlan,
  jpegRoundTrip,
  renderV3,
  type RenderOpts,
} from '../tests/helpers/synthV3';
import { sceneCentres } from '../tests/helpers/simObsV3';
import {
  cachedPredictor,
  kernelPredictor,
  surfaceId,
  truthColours,
} from '../tests/helpers/synthV3Truth';

export interface LayoutSpec {
  name: string;
  pinLayout: PinLayout;
  pinw: number;
}

export const LAYOUTS: LayoutSpec[] = [
  { name: 'alternate (pin 1.1 mm)', pinLayout: 'alternate', pinw: 1.1 },
  { name: 'pairs (pin 1.1 mm, 141.9 mm piece)', pinLayout: 'pairs', pinw: 1.1 },
  {
    name: 'pairs (pin 0.55 mm, 128.7 mm piece)',
    pinLayout: 'pairs',
    pinw: 0.55,
  },
];

export interface Condition {
  name: string;
  /** Horizontal light gradient, fraction per 10 mm of plate. */
  gradPer10?: number;
  /** Fractional change of the light per mm of height. */
  vertical?: number;
  /** Glare amount (linear) on every roof and top (units and pins). */
  glare?: number;
  noise?: number;
  jpeg?: boolean;
  clickNoisePx?: number;
}

export const CONDITIONS: Condition[] = [
  { name: 'clean' },
  { name: 'noise + JPEG', noise: 0.01, jpeg: true },
  { name: 'gradient 1 %/10 mm', gradPer10: 0.01, noise: 0.01, jpeg: true },
  { name: 'gradient 2 %/10 mm', gradPer10: 0.02, noise: 0.01, jpeg: true },
  { name: 'vertical gradient', vertical: 0.01, noise: 0.01, jpeg: true },
  { name: 'glare on roofs and tops', glare: 0.3, noise: 0.01, jpeg: true },
  { name: 'click noise 1.5 px', clickNoisePx: 1.5, noise: 0.01, jpeg: true },
  {
    name: 'combined',
    gradPer10: 0.01,
    vertical: 0.005,
    glare: 0.15,
    noise: 0.01,
    jpeg: true,
    clickNoisePx: 1,
  },
];

const FILAMENTS = [
  { mut: [6, 9, 14], alb: [0.35, 0.93, 0.96] },
  { mut: [12, 6, 10], alb: [0.96, 0.3, 0.88] },
  { mut: [9, 10, 5], alb: [0.97, 0.95, 0.4] },
  { mut: [45, 45, 45], alb: [0.08, 0.08, 0.08] },
  { mut: [25, 25, 25], alb: [0.995, 0.994, 0.99] },
] as { mut: RGB; alb: RGB }[];

export interface Stat {
  n: number;
  median: number;
  p90: number;
}
export interface Result {
  layout: string;
  condition: string;
  all: Stat;
  ends: Stat;
  /** Mean pixel counts of the sample boxes by kind: unit patches and pin patches. */
  pixels: { unit: number; pin: number };
  /** Piece length (base x extent), mm. */
  pieceMm: number;
  /** Share of readings with an extrapolated reference. */
  extrapolated: number;
}

const quantile = (v: number[], q: number): number => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
};
const stat = (v: number[]): Stat => ({
  n: v.length,
  median: quantile(v, 0.5),
  p90: quantile(v, 0.9),
});

export async function runComparison(o: {
  layouts?: LayoutSpec[];
  conditions?: Condition[];
  seeds?: number;
  width?: number;
  photons?: number;
  onResult?: (r: Result) => void;
}): Promise<Result[]> {
  const seeds = o.seeds ?? 4;
  const width = o.width ?? 1600;
  const store: Record<string, RGB> = {};
  const predict = cachedPredictor(
    kernelPredictor({
      filaments: FILAMENTS,
      ri: 0.6,
      photons: o.photons ?? 4000,
      seed: 11,
    }),
    store,
  );
  const out: Result[] = [];
  for (const L of o.layouts ?? LAYOUTS) {
    const plan: PlateV3Plan = cmykwPlan(0.42, {
      pinLayout: L.pinLayout,
      pinw: L.pinw,
      unitsPerPiece: 11,
    });
    for (const C of o.conditions ?? CONDITIONS) {
      const errs: number[] = [];
      const endErrs: number[] = [];
      const unitPx: number[] = [];
      const pinPx: number[] = [];
      let extrap = 0,
        total = 0;
      for (let seed = 1; seed <= seeds; seed++)
        for (const piece of [0, 1]) {
          const pc = plan.pieces[piece];
          const cameras = sceneCentres(plan, piece);
          const colours = truthColours(plan, predict, { cameras });
          const ends = new Set([pc.units[0], pc.units[pc.units.length - 1]]);
          for (const photo of ['F', 'T'] as const) {
            const { len } = pieceFrame(plan, photo, piece);
            const mmWide = len / 0.95;
            const half = ((C.gradPer10 ?? 0) * mmWide) / 2 / 10;
            const glare = C.glare
              ? plan.units
                  .filter((u) => u.piece === piece)
                  .flatMap((u) =>
                    photo === 'F'
                      ? [`F:roofF:${u.index}`]
                      : [`T:top:${u.index}`, `T:roofT:${u.index}`],
                  )
                  .concat(
                    Array.from(
                      { length: pc.pinCount },
                      (_, j) => pc.pinFirst + j,
                    ).flatMap((k) =>
                      photo === 'F'
                        ? [`F:pinRoofF:${k}`]
                        : [`T:pinTop:${k}`, `T:pinRoofT:${k}`],
                    ),
                  )
                  .map((feature) => ({ feature, amount: C.glare! }))
              : undefined;
            const opts: RenderOpts = {
              piece,
              width,
              seed: seed * 17 + piece * 3 + (photo === 'T' ? 1 : 0),
              ...(C.gradPer10
                ? { gradient: [1 - half, 1 + half] as [number, number] }
                : {}),
              ...(C.vertical ? { vertical: C.vertical } : {}),
              ...(glare ? { glare } : {}),
              ...(C.noise ? { noise: C.noise, quantize: true } : {}),
              ...(C.clickNoisePx ? { clickNoisePx: C.clickNoisePx } : {}),
            };
            const r = renderV3(plan, photo, colours, opts);
            const image = C.jpeg ? jpegRoundTrip(r.image, 90) : r.image;
            const m = measureV3(plan, {
              id: photo,
              piece,
              image,
              clicks: r.clicks,
            });
            const read = new Map(m.readings.map((x) => [x.id, x]));
            for (const b of layoutBoxes(plan, photo, undefined, piece)) {
              const rd = read.get(b.id);
              if (rd) (b.feature.startsWith('pin') ? pinPx : unitPx).push(rd.n);
              const pf = PIN_OF[b.feature];
              if (!pf || b.unit === undefined || !rd) continue;
              const kr = pinReference(
                plan,
                (id) => read.get(id),
                photo,
                pf,
                'K',
                b.unit,
              );
              const wr = pinReference(
                plan,
                (id) => read.get(id),
                photo,
                pf,
                'W',
                b.unit,
              );
              if (!kr || !wr) continue;
              const kT = colours(surfaceId(kr.ids[0]))!;
              const wT = colours(surfaceId(wr.ids[0]))!;
              const sT = colours(surfaceId(b.id))!;
              const recon = [0, 1, 2].map((c) => {
                const q =
                  (rd.lin[c] - kr.reading.lin[c]) /
                  (wr.reading.lin[c] - kr.reading.lin[c]);
                return kT[c] + q * (wT[c] - kT[c]);
              }) as RGB;
              const e = deltaE00(linToLab(recon), linToLab(sT));
              errs.push(e);
              if (ends.has(b.unit)) endErrs.push(e);
              total++;
              if (kr.extrapolated || wr.extrapolated) extrap++;
            }
          }
        }
      const mean = (v: number[]) =>
        v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
      const res: Result = {
        layout: L.name,
        condition: C.name,
        all: stat(errs),
        ends: stat(endErrs),
        pixels: { unit: mean(unitPx), pin: mean(pinPx) },
        pieceMm: plan.pieces[0].base.x1 - plan.pieces[0].base.x0,
        extrapolated: extrap / Math.max(1, total),
      };
      out.push(res);
      o.onResult?.(res);
    }
  }
  return out;
}
