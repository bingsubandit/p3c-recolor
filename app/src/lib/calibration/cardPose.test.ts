import { describe, expect, it } from 'vitest';
import { cardHomography } from './cardMeasure';
import {
  lensOf,
  logCameraAbove,
  POSE_PARAMS,
  poseFromHomography,
  poseHomography,
  posePoint,
  shiftPose,
  turnPose,
} from './cardPose';

const W = 2016,
  H = 1512,
  width = 119,
  height = 20;
const lens = lensOf(W, H, 26);

/** A card facing the camera, `up` degrees seen from above, 200 mm away, its face centred in the picture. */
function view(up: number): number[] {
  const a = (up * Math.PI) / 180;
  // rotation about the card's u axis: v down goes away from a camera above
  return [
    a,
    0,
    0,
    -width / 2,
    (-height / 2) * Math.cos(a),
    200 - (height / 2) * Math.sin(a),
    lens.lnF,
  ];
}
/** the same view with the camera rolled by half a turn: the card stands on its head in the picture */
const onItsHead = (p: number[]) => {
  const q = corners(p).map(({ x, y }) => ({ x: W - x, y: H - y }));
  return poseFromHomography(
    cardHomography(width, height, [q[0], q[1], q[2], q[3]])!,
    lens,
  )!;
};
const sure = Array.from({ length: POSE_PARAMS }, () =>
  new Array<number>(POSE_PARAMS).fill(0),
);
const above = (p: number[]) =>
  Math.exp(logCameraAbove(p, sure, lens, height, width));

const corners = (p: number[]) => {
  const at = posePoint(p, lens, 1);
  return [
    at(0, 0, 0)!,
    at(width, 0, 0)!,
    at(width, height, 0)!,
    at(0, height, 0)!,
  ] as const;
};

describe('the pose of the card', () => {
  it('projects the face as its homography does', () => {
    const p = view(20);
    const Hp = poseHomography(p, lens)!;
    const q = cardHomography(width, height, [...corners(p)])!;
    Hp.forEach((x, i) => expect(x).toBeCloseTo(q[i], 6));
  });

  it('is recovered from the homography of its outline', () => {
    const p = view(15);
    const got = poseFromHomography(
      cardHomography(width, height, [...corners(p)])!,
      lens,
    )!;
    got.forEach((x, i) => expect(x).toBeCloseTo(p[i], 5));
  });

  it('turned by half a turn keeps the outline, and turned twice is itself', () => {
    const p = view(10);
    const a = corners(p),
      b = corners(turnPose(p, width, height));
    for (let i = 0; i < 4; i++) {
      expect(b[i].x).toBeCloseTo(a[(i + 2) % 4].x, 6);
      expect(b[i].y).toBeCloseTo(a[(i + 2) % 4].y, 6);
    }
    turnPose(turnPose(p, width, height), width, height).forEach((x, i) =>
      expect(x).toBeCloseTo(p[i], 6),
    );
  });

  it('shifts along the face', () => {
    const p = view(10);
    const at = posePoint(p, lens, 1);
    const moved = posePoint(shiftPose(p, 29), lens, 1);
    expect(moved(0, 0, 0)!.x).toBeCloseTo(at(29, 0, 0)!.x, 6);
  });

  it('puts the camera above the table for the right way up only, once the angle tells', () => {
    // 20 degrees: the turned pose of the same outline would have the camera 20 degrees below the card
    const right = view(20);
    expect(above(right)).toBeGreaterThan(0.99);
    expect(above(turnPose(right, width, height))).toBeLessThan(0.01);
    // a card standing on its head in the picture, seen from above, is as possible as upright
    expect(above(onItsHead(right))).toBeGreaterThan(0.99);
    // level with the card both ways stay open
    expect(above(view(0))).toBeGreaterThan(0.9);
    expect(above(turnPose(view(0), width, height))).toBeGreaterThan(0.9);
  });

  it('knows less without the focal length', () => {
    expect(lensOf(W, H).sigma).toBeGreaterThan(lensOf(W, H, 26).sigma);
    expect(lensOf(W, H).lnF).toBeCloseTo(lens.lnF, 12);
  });
});
