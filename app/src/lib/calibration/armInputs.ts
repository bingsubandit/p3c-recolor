// The fit's readings as the scored arm of job 1 takes them (benchmark/calibratedArm.ts, `readingsOf` and
// `fitObservations`), from the dialog's per-photo readings. Used with the `lmmap` fit (stages.ts).
import type { RGB } from '../color';
import type { CardPlan } from './card';
import { toModelScale, type MeasuredNub } from './measure';
import type { Bases } from './inputs';
import { centre } from './centre';

/**
 * Colour cells only: the black and white strips are references, not observations. Each cell is the centre of the
 * readings of the photos that read it without a warning (of all of them for an accepted cell that every photo warned
 * about: the user said to fit it), per channel, scaled with the clean estimate's `bases`; its
 * standard error is the inverse-variance one. No reading is set aside as back light or glare. Job 1 scored pairs of
 * photos; one photo alone, or more than two, take the same rule but were not scored as a set of that size.
 */
export function armInputs(
  plan: Pick<CardPlan, 'cells'>,
  photos: readonly (readonly MeasuredNub[])[],
  accepted: ReadonlySet<number>,
  bases: Bases,
): MeasuredNub[] {
  const out: MeasuredNub[] = [];
  for (const index of [...accepted].sort((a, b) => a - b)) {
    if (index >= plan.cells) continue;
    const read = photos.flatMap((nubs) =>
      nubs.filter((n) => n.index === index),
    );
    const clean = read.filter((n) => !n.warning);
    const obs = clean.length ? clean : read;
    if (!obs.length) continue;
    const of = (f: (n: MeasuredNub) => RGB) =>
      [0, 1, 2].map((c) => centre(obs.map((n) => f(n)[c]))) as RGB;
    // readings stored by early builds have no relative value; the centre commutes with the scaling to the model
    const rel = obs.every((n) => n.rel) ? of((n) => n.rel!) : undefined;
    const relSe = obs.every((n) => n.relSe)
      ? ([0, 1, 2].map((c) =>
          Math.sqrt(
            1 /
              obs.reduce(
                (a, n) => a + 1 / Math.max(1e-12, n.relSe![c]) ** 2,
                0,
              ),
          ),
        ) as RGB)
      : undefined;
    const lin = rel
      ? toModelScale(rel, obs[0].norm ?? 'kw', bases)
      : of((n) => n.lin);
    const { rel: _r, relSe: _s, se: _e, ...rest } = obs[0];
    out.push({
      ...rest,
      ...bases,
      lin,
      ...(rel ? { rel } : {}),
      ...(relSe ? { relSe } : {}),
    });
  }
  return out;
}
