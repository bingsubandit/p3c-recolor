// Row target of the one-step palette: the weighted ΔE00 medoid of a row's member colours, the member that
// minimises sum_k w_k ΔE00(member, t_k) (project/research/onestep-palette-2026-12.md, "Row wanted colour").
// A medoid is always one of the members, so it is a colour the model has, and it is robust to the few
// outlying members a mean would be pulled by. Exact: every candidate's sum is accumulated with early
// abandoning once it exceeds the best so far; ties go to the lowest index.
import { deltaE00, type Lab } from '../color';

export interface Medoid {
  /** index into `labs` */
  index: number;
  /** sum_k w_k ΔE00(medoid, t_k) */
  cost: number;
}

/** Weighted ΔE00 medoid of labs[k] (weights w[k]) over `members` (all colours when omitted). */
export function weightedMedoid(
  labs: readonly Lab[],
  w: ArrayLike<number>,
  members?: readonly number[],
): Medoid {
  const idx = members ?? labs.map((_, i) => i);
  if (!idx.length) throw new Error('medoid of no colours');
  let best = { index: idx[0], cost: Infinity };
  for (const c of idx) {
    let s = 0;
    for (const k of idx) {
      if (k === c) continue;
      s += w[k] * deltaE00(labs[c], labs[k]);
      if (s >= best.cost) break;
    }
    if (s < best.cost) best = { index: c, cost: s };
  }
  return best;
}

/**
 * Medoid of every row: `row[i]` is the row (any key) of client i. Returns the medoid client of each row key,
 * with the weighted mean ΔE00 of the members to it.
 */
export function rowMedoids<K>(
  labs: readonly Lab[],
  w: ArrayLike<number>,
  row: readonly K[],
): Map<K, Medoid & { meanDe: number }> {
  const groups = new Map<K, number[]>();
  row.forEach((r, i) => {
    const g = groups.get(r);
    if (g) g.push(i);
    else groups.set(r, [i]);
  });
  const out = new Map<K, Medoid & { meanDe: number }>();
  for (const [r, members] of groups) {
    const m = weightedMedoid(labs, w, members);
    const tw = members.reduce((s, k) => s + w[k], 0);
    out.set(r, { ...m, meanDe: tw > 0 ? m.cost / tw : 0 });
  }
  return out;
}
