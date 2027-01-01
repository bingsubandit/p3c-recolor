// The fit's readings from the dialog's per-photo readings (`lmmap`, stages.ts): the photos of a cell are combined
// as the dialog combines them (combine.ts).
import type { RGB } from '../color';
import type { CardPlan } from './card';
import { combineMeasurements } from './combine';
import { toModelScale, type MeasuredNub, type NormMethod } from './measure';
import type { Bases } from './inputs';

/** The reference-relative value whose `toModelScale` (an affine map per channel) is `lin`, and that map's slope. */
function fromModelScale(lin: RGB, mode: NormMethod, bases: Bases) {
  const at = (x: number) => toModelScale([x, x, x], mode, bases);
  const zero = at(0),
    slope = at(1).map((v, c) => v - zero[c]) as RGB;
  return {
    rel: lin.map((v, c) => (v - zero[c]) / slope[c]) as RGB,
    slope,
  };
}

/**
 * Colour cells only: the black and white strips are references, not observations. Each cell is `combineMeasurements`
 * of the photos that read it without a warning (of all of them for an accepted cell that every photo warned about:
 * the user said to fit it), every photo's value first brought to the model's scale with the clean estimate's
 * `bases`: weights 1 / (se^2 + sigma_b^2), Huber's estimator, and its back-light and glare tests. One photo is
 * taken as it is.
 */
export function armInputs(
  plan: Pick<CardPlan, 'cells'>,
  photos: readonly (readonly MeasuredNub[])[],
  accepted: ReadonlySet<number>,
  bases: Bases,
): MeasuredNub[] {
  const wanted = (n: MeasuredNub) =>
    n.index < plan.cells && accepted.has(n.index);
  const clean = new Set(
    photos.flatMap((nubs) =>
      nubs.filter((n) => wanted(n) && !n.warning).map((n) => n.index),
    ),
  );
  const warned = new Map(
    photos.flatMap((nubs) =>
      nubs.flatMap((n) => (n.warning ? [[n.index, n.warning] as const] : [])),
    ),
  );
  const scaled = photos.map((nubs) =>
    nubs
      .filter((n) => wanted(n) && !(n.warning && clean.has(n.index)))
      .map((n): MeasuredNub => {
        const mode = n.norm ?? 'kw';
        const lin = toModelScale(n.rel!, mode, bases);
        const up =
          n.relSe &&
          toModelScale(
            n.rel!.map((v, c) => v + n.relSe![c]) as RGB,
            mode,
            bases,
          );
        const { warning: _w, se: _s, ...rest } = n;
        return {
          ...rest,
          ...bases,
          lin,
          ...(up ? { se: up.map((v, c) => Math.abs(v - lin[c])) as RGB } : {}),
        };
      }),
  );
  return combineMeasurements(scaled).nubs.map((n) => {
    const { rel, slope } = fromModelScale(n.lin, n.norm ?? 'kw', bases);
    const { se, relSe: _r, ...rest } = n;
    return {
      ...rest,
      ...(clean.has(n.index) ? {} : { warning: warned.get(n.index) }),
      rel,
      ...(se ? { relSe: se.map((v, c) => v / Math.abs(slope[c])) as RGB } : {}),
    };
  });
}
