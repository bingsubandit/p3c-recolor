// The mark of the card's front: "the side with the small tab is the front" (the two faces look alike). One plain tab
// with rounded outer corners in the middle of the foot's front edge, as high as the foot, in the foot's filament: no
// support, and it hides no cell or strip. It is for the person holding the card. In a photo taken level with the card it
// shows only as a lip of a few pixels, so nothing reads it from a photo: the side check is done on the colours
// (cardSide.ts). 8 x 4 mm is easy to see and feel in the hand, many extrusion lines wide, and the second card's tab of
// a multi-card print fits the gap between cards.
import type { Soup } from '../strip';
import type { CardSizes } from './cardDesigns';
import { CARD } from './cardGeometry';

/** Segments of each rounded corner. */
const ARC = 6;

/** The tab seen from above, counter-clockwise, centred on x = 0, its inner edge on y = 0, sticking out to -y. */
export function tabOutline(
  size: Pick<CardSizes, 'tabWide' | 'tabDeep' | 'tabRadius'> = CARD,
): [number, number][] {
  const { tabWide: w, tabDeep: d, tabRadius: r } = size;
  const arc = (cx: number, cy: number, from: number) =>
    Array.from({ length: ARC + 1 }, (_, i): [number, number] => {
      const a = from + (i / ARC) * (Math.PI / 2);
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    });
  return [
    [-w / 2, 0],
    ...arc(-w / 2 + r, -d + r, Math.PI),
    ...arc(w / 2 - r, -d + r, (3 * Math.PI) / 2),
    [w / 2, 0],
  ];
}

/** Adds the tab as one closed part against the foot's front edge `yFront`, centred on x = `cx`. */
export function addFrontMark(
  s: Soup,
  cx: number,
  yFront: number,
  state: number,
  size: CardSizes,
) {
  type P = [number, number, number];
  const ring = tabOutline(size).map(([x, y]) => [cx + x, yFront + y]);
  const at = (i: number, z: number): P => [ring[i][0], ring[i][1], z];
  const top = size.footThickness;
  s.begin('front mark', state);
  for (let i = 1; i + 1 < ring.length; i++) {
    s.add(at(0, top), at(i, top), at(i + 1, top), state);
    s.add(at(0, 0), at(i + 1, 0), at(i, 0), state);
  }
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    s.add(at(i, 0), at(j, 0), at(j, top), state);
    s.add(at(i, 0), at(j, top), at(i, top), state);
  }
}
