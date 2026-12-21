// Synthetic photos of the job-1 evaluation cards (no real photo): each cell is painted with a reference-relative value
// chosen by the caller (plus Gaussian noise of a known sd per photo and cell), the K and W strips with the plan's own
// black and white, under a lighting gradient and a slight perspective (tests/helpers/cardPhoto.ts). Used by the scorer's
// unit test and by the rehearsal (sims/job1_rehearsal.sim.ts). Deterministic for a seed.
import { PNG } from 'pngjs';
import { hexToLin, linToHex } from '../../src/lib/color';
import type { CardPlan } from '../../src/lib/calibration/card';
import type { ImageLike } from '../../src/lib/calibration/measure';
import type { Decoder } from '../../src/lib/benchmark/intake';
import { mulberry32 } from '../../src/lib/benchmark/calibratedArm';
import { renderCardPhoto } from './cardPhoto';

export const decodePng: Decoder = (bytes) => {
  const p = PNG.sync.read(Buffer.from(bytes));
  const image: ImageLike = { width: p.width, height: p.height, data: p.data };
  return { image, warnings: [] };
};

/** Standard normal from a uniform stream (Box-Muller). */
function gauss(rnd: () => number): number {
  const u = Math.max(1e-12, rnd());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

export interface PlatePhotoOpts {
  /** the card's reference-relative value of plan cell i (0-based), before noise */
  rel: (card: 'A' | 'B', cell: number) => [number, number, number];
  /** sd of the noise added to rel, per channel, per photo and cell */
  noiseSd: number;
  photosPerCard: number;
  seed: number;
}

/** The black and white linear values the renderer paints for the plan's strips. */
export function stripLin(plan: CardPlan) {
  const k = plan.nubs.find((n) => n.kind === 'black')?.hex ?? '#151515';
  const w = plan.nubs.find((n) => n.kind === 'white')?.hex ?? '#e8e8e8';
  return { k: hexToLin(k), w: hexToLin(w) };
}

export function renderPlatePhotos(
  plans: Record<'A' | 'B', CardPlan>,
  o: PlatePhotoOpts,
): { card: 'A' | 'B'; name: string; bytes: Uint8Array }[] {
  const rnd = mulberry32(o.seed);
  const out: { card: 'A' | 'B'; name: string; bytes: Uint8Array }[] = [];
  for (const card of ['A', 'B'] as const)
    for (let p = 0; p < o.photosPerCard; p++) {
      const plan = structuredClone(plans[card]);
      const { k, w } = stripLin(plan);
      for (let i = 0; i < plan.cells; i++) {
        const rel = o.rel(card, i);
        const lin = [0, 1, 2].map((c) => {
          const r = Math.min(
            0.98,
            Math.max(0.01, rel[c] + o.noiseSd * gauss(rnd)),
          );
          return k[c] + r * (w[c] - k[c]);
        });
        plan.nubs[i].hex = linToHex(lin as [number, number, number]);
      }
      const { png } = renderCardPhoto(plan, {
        gradientX: 0.1 + 0.04 * p + (card === 'B' ? 0.03 : 0),
        gradientY: 0.05,
      });
      out.push({
        card,
        name: `${card}_${p + 1}.png`,
        bytes: new Uint8Array(png),
      });
    }
  return out;
}
