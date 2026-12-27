// Is the outline on the card, end to end? The strips repeat with one period, so an outline moved along the card by a
// period fits all but its end strips: a card cut off by the picture's edge can be fitted into the background beside
// its other end, and every patch is then read from the wrong recipe. The pattern itself tells: only the two end pairs
// (black strip, white strip) distinguish the outline from its moved copies. Own module: cardMeasure.ts and the
// detector are pinned by the registered evaluation.
//
// A pair is there when its white window reads above, and its black window below, the geometric mean of the next
// inner black and white strips (the midpoint of the two levels in log luminance, where each value is equally likely
// to be either). A strip has two halves (the rows), and one row showing both strips is enough: a sheen or a shadow
// covers part of a strip. Background that is the same in both windows of a row, whatever its level, cannot be both.
//
// A missing pair alone is not refused (a covered strip is measureCard's business). The outline is wrong when the copy
// moved away from that end by a period explains the pattern better: its own end pair is there, or it leaves the
// picture, which then cannot show the card's other end. (A white end strip covered over both rows, less than a period
// from the other edge of the picture, gives the same evidence and is refused with it.)
import { CARD } from './cardGeometry';
import {
  cardHomography,
  project,
  sampleWin,
  stripWin,
  type Corners,
} from './cardMeasure';
import type { CardPlan } from './card';
import type { ImageLike } from './measure';

export type PhotoEdge = 'left' | 'right' | 'top' | 'bottom';

export interface OutlineFault {
  /** the picture's edge that cuts the card off; absent: the outline is off, but the card fits in the picture */
  edge?: PhotoEdge;
}

type Strip = { kind: 'black' | 'white'; u0: number; u1: number };

export function outlineFault(
  image: ImageLike,
  corners: Corners,
  plan: Pick<CardPlan, 'width' | 'height' | 'strips'>,
): OutlineFault | undefined {
  const { width, height, strips } = plan;
  const H = cardHomography(width, height, corners);
  const n = strips.length;
  // fewer than two periods: no inner pair to compare with
  if (!H || n < 5) return undefined;
  const period = strips[2].u0 - strips[0].u0;
  const inPicture = (u: number, v: number) => {
    const p = project(H, u, v);
    return (
      p.x >= 0 && p.y >= 0 && p.x <= image.width - 1 && p.y <= image.height - 1
    );
  };
  const edge = CARD.patch / 2;
  /** luminance of the strip's two halves; undefined: that half is not in the picture */
  const halves = (s: Strip) =>
    [
      [edge, height / 2 - edge / 2],
      [height / 2 + edge / 2, height - edge],
    ].map(([v0, v1]) => {
      const w = stripWin(s, v0, v1);
      if (![w.u0, w.u1].every((u) => inPicture(u, v0) && inPicture(u, v1)))
        return undefined;
      const [r, g, b] = sampleWin(image, H, w);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    });
  const seen = (s: Strip) => halves(s).filter((y) => y !== undefined);
  // `from` is the end (0 left, 1 right of the card), `i` counts strips inwards from it
  const at = (from: 0 | 1, i: number) => strips[from ? n - 1 - i : i];
  const moved = (s: Strip, du: number): Strip => ({
    ...s,
    u0: s.u0 + du,
    u1: s.u1 + du,
  });
  for (const end of [1, 0] as const) {
    const black = Math.min(...seen(at(end, 2))),
      white = Math.max(...seen(at(end, 3)));
    // the inner pair itself is not there: nothing to compare with
    if (!(white > black)) continue;
    const t = Math.sqrt(Math.max(black, 0) * white);
    const there = (from: 0 | 1, du: number) => {
      const k = halves(moved(at(from, 0), du)),
        w = halves(moved(at(from, 1), du));
      // one row must show both strips of the pair; a pair outside the picture says nothing
      const rows = k.flatMap((y, i) =>
        y === undefined || w[i] === undefined ? [] : [w[i] > t && y < t],
      );
      return !rows.length || rows.includes(true);
    };
    if (there(end, 0)) continue;
    const sign = end ? -1 : 1;
    const other = end ? 0 : 1;
    // one period is enough: an outline more periods off finds strips at its own end after one step, or none left in
    // the picture
    const du = sign * period;
    const far = (other ? width : 0) + du;
    if (inPicture(far, 0) && inPicture(far, height)) {
      if (there(other, du)) return {};
      continue;
    }
    const a = project(H, 0, height / 2),
      b = project(H, du, height / 2);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    if (Math.abs(dx) >= Math.abs(dy))
      return { edge: dx < 0 ? 'left' : 'right' };
    return { edge: dy < 0 ? 'top' : 'bottom' };
  }
  return undefined;
}
