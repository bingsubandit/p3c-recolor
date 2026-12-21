// The example drawing of the tops marking task: a synthetic render (topsSynth) of the slot's piece from the slot's view,
// with the current face outlined and its four corners numbered. Nothing is hand drawn: the quads come from the same
// camera and the same frozen geometry that make the image.
import type { RGB } from './color';
import type { Pt } from './calibration/measure';
import type { FaceKind, TopsGeometry } from './calibration/tops/topsGeometry';
import { VIEW_FACES } from './calibration/tops/topsReadout';
import {
  faceCornersPx,
  render,
  rng,
  type Paint,
} from './calibration/tops/topsSynth';
import {
  parseSlotKey,
  topsSteps,
  topsViewCamera,
  type TopsStep,
} from './devTops';

export const EXAMPLE_W = 960,
  EXAMPLE_H = 720;

/** The geometry of one piece (the pieces are separate objects; one photo shows one). */
export const exampleOwn = (
  geom: TopsGeometry,
  piece: number,
): TopsGeometry => ({
  ...geom,
  units: geom.units.filter((u) => u.piece === piece),
  pins: geom.pins.filter((p) => p.piece === piece),
});

const FACE_COLOUR: Record<FaceKind, RGB> = {
  top: [0.5, 0.55, 0.62],
  slope20: [0.4, 0.45, 0.38],
  wall: [0.55, 0.45, 0.4],
  slope45: [0.35, 0.38, 0.5],
};
/** Flat colours by face kind; the black pins dark, the white pins light, so the units and the pins tell apart. */
export const examplePaint = (geom: TopsGeometry): Paint => {
  const pin = new Map(geom.pins.map((p) => [p.id, p.material]));
  return {
    colour: (el, face) => {
      const m = pin.get(el);
      if (m === 'K') return [0.03, 0.03, 0.03];
      if (m === 'W') return [0.85, 0.85, 0.85];
      return FACE_COLOUR[face];
    },
  };
};

export function exampleImage(geom: TopsGeometry, slot: string) {
  const k = parseSlotKey(slot)!;
  const cam = topsViewCamera(geom, k.piece, k.view, EXAMPLE_W, EXAMPLE_H);
  const img = render(
    exampleOwn(geom, k.piece),
    cam,
    EXAMPLE_W,
    EXAMPLE_H,
    VIEW_FACES[k.view],
    examplePaint(geom),
    1,
    rng(5),
    0,
    0.2,
  );
  return { cam, img };
}

export interface ExampleStep {
  step: TopsStep;
  /** the four corners of the current face in the example image, in the face's corner order */
  quad: Pt[];
  /** the corner to click now */
  current: Pt;
  /** crop of the close-up: the face's bounding box with a margin, in image px, at the image's aspect */
  crop: { x: number; y: number; w: number; h: number };
}

export function exampleStep(
  geom: TopsGeometry,
  slot: string,
  i: number,
): ExampleStep | null {
  const k = parseSlotKey(slot);
  if (!k) return null;
  const step = topsSteps(geom, k.piece, k.view)[i];
  if (!step) return null;
  const cam = topsViewCamera(geom, k.piece, k.view, EXAMPLE_W, EXAMPLE_H);
  const el = [...geom.units, ...geom.pins].find((e) => e.id === step.element)!;
  const quad = faceCornersPx(cam, el.faces[step.face]);
  const xs = quad.map((p) => p.x),
    ys = quad.map((p) => p.y);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const asp = EXAMPLE_W / EXAMPLE_H;
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2;
  let w = Math.max((x1 - x0) * 1.8, 80),
    h = Math.max((y1 - y0) * 1.8, 60);
  if (w / h < asp) w = h * asp;
  else h = w / asp;
  return {
    step,
    quad,
    current: quad[step.corner],
    crop: { x: cx - w / 2, y: cy - h / 2, w, h },
  };
}
