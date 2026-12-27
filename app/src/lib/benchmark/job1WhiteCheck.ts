// Job 1's white-only check (preregistration of the S9 rules, Amendment 5): on job 1's own photos, each white strip's
// reading on a row is predicted from the row's OTHER white strips, by the line of card-rel-v2 and by the line of
// card-rel-v1, and compared with what the strip reads. Descriptive: it decides nothing about the methods. It writes
// relative differences only, no colour value.
import type { RGB } from '../color';
import type { CardPlan } from '../calibration/card';
import { CARD } from '../calibration/cardGeometry';
import {
  cardHomography,
  lineAt,
  measureCard,
  sampleWin,
  stripWin,
  whiteWindowKeys,
  type Corners,
} from '../calibration/cardMeasure';
import { CLIP_LIN, type ImageLike } from '../calibration/measure';
import { measureCard as measureCardV1 } from './cardMeasureV1';

export interface WhiteCheck {
  /** strip-row readings predicted (both rules predict the same ones) */
  n: number;
  /** ln(predicted / read), over the readings and the three channels */
  newLine: { rms: number; max: number };
  oldLine: { rms: number; max: number };
}

export function whiteLineCheck(
  shot: { image: ImageLike; corners: Corners; cornerCov?: number[][] },
  plan: CardPlan,
): WhiteCheck {
  const now: Record<string, string> = {};
  const was: Record<string, string> = {};
  measureCard(shot, plan, undefined, now);
  measureCardV1(shot, plan, undefined, was);
  const H = cardHomography(plan.width, plan.height, shot.corners)!;
  const keys = whiteWindowKeys(plan);
  const passes = (v: string | undefined) => v !== 'g3' && v !== 'g4';
  const newD: number[] = [],
    oldD: number[] = [];
  let n = 0;
  const rows = new Set(
    plan.nubs.filter((c) => c.kind === 'recipe').map((c) => c.row),
  );
  for (const row of rows) {
    const v0 = row * CARD.cellH + (CARD.cellH - CARD.patch) / 2;
    // unclipped band readings of the row's white strips, with what each rule allows as a point of its line
    const strips = plan.strips.flatMap((s, i) => {
      if (s.kind !== 'white' || s.nub < 0) return [];
      const rgb = sampleWin(shot.image, H, stripWin(s, v0, v0 + CARD.patch));
      if (rgb.some((x) => x >= CLIP_LIN)) return [];
      return [
        {
          u: (s.u0 + s.u1) / 2,
          rgb,
          // a window a rule never judged (a row with no readable patch) is not used by it
          now: now[keys.get(`${i}:${row}`)!],
          was: was[`s${i}`],
        },
      ];
    });
    for (const t of strips) {
      if (t.now === undefined || !passes(t.now)) continue;
      const others = strips.filter((s) => s !== t);
      const kept = others.filter((s) => s.now !== undefined && passes(s.now));
      const old = others.filter((s) => passes(s.was));
      if (!kept.length || !others.length) continue;
      n++;
      const at = (pts: typeof others): RGB =>
        [0, 1, 2].map((c) =>
          lineAt(
            pts.map((p) => ({ u: p.u, y: p.rgb[c] })),
            t.u,
          ),
        ) as RGB;
      // card-rel-v1 with fewer than two usable strips took the strip beside the cell
      const nearest = [...others].sort(
        (a, b) => Math.abs(a.u - t.u) - Math.abs(b.u - t.u),
      )[0];
      const p = at(kept),
        q = old.length >= 2 ? at(old) : nearest.rgb;
      for (let c = 0; c < 3; c++) {
        newD.push(Math.log(p[c] / t.rgb[c]));
        oldD.push(Math.log(q[c] / t.rgb[c]));
      }
    }
  }
  const of = (d: number[]) => ({
    rms: d.length
      ? Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length)
      : NaN,
    max: d.length ? Math.max(...d.map(Math.abs)) : NaN,
  });
  return { n, newLine: of(newD), oldLine: of(oldD) };
}
