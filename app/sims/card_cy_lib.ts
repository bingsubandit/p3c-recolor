// Shared by card_cy_choose.sim.ts and card_cy_cell.sim.ts: unseen recipes by group, reading noise, strengths.
import { mulberry32 } from '../src/lib/benchmark/calibratedArm';
export interface Rec {
  slots: number[];
  ratios: number[];
}
export const CY: Rec = { slots: [1, 3], ratios: [0.5, 0.5] };
/** ln 2 steps of the true strength of cyan and yellow against the estimate: as assumed, fitting-set direction, opposite, both strong */
export const STRENGTHS: [number, number][] = [
  [0, 0],
  [1, -1],
  [-1, 1],
  [1, 1],
];
export const GROUPS = ['C+Y', 'M+Y', 'C+M', 'C+M+Y', 'white', 'black'] as const;
export type Group = (typeof GROUPS)[number];
export const recKey = (r: Rec) =>
  r.slots.map((s, i) => `${s}:${r.ratios[i].toFixed(2)}`).join('|');
const ONCARD = new Set([
  '1:0.35|2:0.35|3:0.30',
  '1:0.15|2:0.70|3:0.15',
  '1:0.50|2:0.35|3:0.15',
  '1:0.15|2:0.20|3:0.65',
  '1:0.60|2:0.25|3:0.15',
  '1:0.25|2:0.35|5:0.40',
  '2:0.15|3:0.15|5:0.70',
  '2:0.35|3:0.50|4:0.15',
  '1:0.85|4:0.15',
  '2:0.85|4:0.15',
  '3:0.85|4:0.15',
  '4:0.15|5:0.85',
  '4:0.45|5:0.55',
]);
/** 5 % grid, every share at least 15 %, no cell of any variant of the card */
export function targets(): { group: Group; r: Rec }[] {
  const out: { group: Group; r: Rec }[] = [];
  const two = (group: Group, a: number, b: number, shares: number[]) => {
    for (const x of shares)
      out.push({
        group,
        r: { slots: [a, b], ratios: [x, +(1 - x).toFixed(2)] },
      });
  };
  two('C+Y', 1, 3, [0.2, 0.35, 0.65, 0.8]);
  two('M+Y', 2, 3, [0.2, 0.35, 0.65, 0.8]);
  two('C+M', 1, 2, [0.2, 0.35, 0.65, 0.8]);
  const u = mulberry32(20270301);
  const draw = (group: Group, slots: number[], n: number) => {
    const pool: Rec[] = [];
    for (let a = 15; a <= 70; a += 5)
      for (let b = 15; a + b <= 85; b += 5)
        pool.push({ slots, ratios: [a / 100, b / 100, (100 - a - b) / 100] });
    const free = pool.filter((r) => !ONCARD.has(recKey(r)));
    for (let i = 0; i < n; i++) {
      const j = i + Math.floor(u() * (free.length - i));
      [free[i], free[j]] = [free[j], free[i]];
      out.push({ group, r: free[i] });
    }
  };
  draw('C+M+Y', [1, 2, 3], 6);
  two('white', 1, 5, [0.45]);
  two('white', 2, 5, [0.45]);
  two('white', 3, 5, [0.45]);
  draw('white', [1, 2, 5], 1);
  draw('white', [1, 3, 5], 1);
  draw('white', [2, 3, 5], 1);
  two('black', 1, 4, [0.7]);
  two('black', 2, 4, [0.7]);
  two('black', 3, 4, [0.7]);
  draw('black', [1, 2, 4], 1);
  draw('black', [1, 3, 4], 1);
  draw('black', [2, 3, 4], 1);
  return out;
}
/**
 * Lab sd per axis of one capture set (the mean of two photos): the median difference of two photos of the same cell, by
 * class (project/evidence-index.md, "Figures to plan with"), over 1.538 (median of chi, 3 df), sqrt 2 (one photo) and sqrt 2 (mean of two).
 */
export function noiseSd(r: Rec): number {
  const pair =
    r.slots.length === 1
      ? 3.6
      : r.slots.includes(4)
        ? r.slots.includes(5) && r.ratios[r.slots.indexOf(4)] > 0.3
          ? 5.5
          : 2.1
        : r.slots.includes(5)
          ? 1.1
          : 1.2;
  return pair / 1.538 / 2;
}
