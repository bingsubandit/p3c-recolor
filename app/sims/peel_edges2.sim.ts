// Second test of the edges (peel_edges.sim.ts was the first, passed at commit 155bedc8). It had no rays at the bottom
// edge, and two faults of the search showed after it: a part standing on the floor faded there, and the wall behind a
// flat fold was not found. Both are mended, so the rule is judged again, on 10 scenes nobody has run, with rays at the
// bottom edge too. Same limits, registered before the run; one run; no tuning after it.
import { it } from 'vitest';
import { edgeTest, type EdgeScene, opaque, see } from './lib/peelEdgeTest';
import { O, RK, RW, tint, view } from './lib/peelReference';
import { boxShape, cylinderShape, prismShape } from './lib/peelShapes';

Object.assign(O, {
  plum: tint('#A03080', 5),
  amber: tint('#FFB000', 5),
  jade: tint('#20A070', 5),
  rose: tint('#FF6FA0', 8),
  navy: tint('#3050C0', 5),
});
const S: EdgeScene[] = [
  {
    name: 'solid plum box on the floor',
    bodies: [see(boxShape([-7, -11, 0], [14, 22, 16], 35), 'plum')],
    floor: RW,
    dir: view(55, 22),
    mid: [0, 0, 8],
  },
  {
    name: 'hollow plum box on the floor',
    bodies: [see(boxShape([-7, -11, 0], [14, 22, 16], 35), 'plum', false)],
    floor: RW,
    dir: view(55, 22),
    mid: [0, 0, 8],
  },
  {
    name: 'hollow amber six-sided prism',
    bodies: [see(prismShape([0, 0, 0], 10, 14, 6, 20), 'amber', false)],
    floor: RW,
    dir: view(5, 30),
    mid: [0, 0, 7],
  },
  {
    name: 'hollow jade eight-sided prism on black',
    bodies: [see(prismShape([0, 0, 0], 13, 18, 8, 12), 'jade', false)],
    floor: RK,
    dir: view(5, 28),
    mid: [0, 0, 9],
  },
  {
    name: 'solid jade twelve-sided prism',
    bodies: [see(prismShape([0, 0, 0], 8, 20, 12, 4), 'jade')],
    floor: RW,
    dir: view(5, 18),
    mid: [0, 0, 10],
  },
  {
    name: 'hollow rose cylinder of 10 mm',
    bodies: [see(cylinderShape([0, 0, 0], 5, 16), 'rose', false)],
    floor: RW,
    dir: view(5, 25),
    mid: [0, 0, 8],
  },
  {
    name: 'solid clear prism of three sides on black',
    bodies: [see(prismShape([0, 0, 0], 6, 18, 3, 80), 'clear')],
    floor: RK,
    dir: view(5, 25),
    mid: [0, 0, 9],
  },
  {
    name: 'solid navy box with an opaque yellow core',
    bodies: [
      see(boxShape([-9, -9, 0], [18, 18, 18], 40), 'navy'),
      opaque(boxShape([-3, -3, 4], [6, 6, 10], 40), [0.75, 0.6, 0.05]),
    ],
    floor: RW,
    dir: view(70, 30),
    mid: [0, 0, 9],
  },
  {
    name: 'solid rose cylinder on an opaque blue base',
    bodies: [
      see(cylinderShape([0, 0, 6], 9, 12), 'rose'),
      opaque(cylinderShape([0, 0, 0], 9, 6), [0.06, 0.12, 0.5], Math.PI * 81),
    ],
    floor: RW,
    dir: view(5, 32),
    mid: [0, 0, 12],
  },
  {
    name: 'hollow clear box with an opaque black core',
    bodies: [
      see(boxShape([-10, -10, 0], [20, 20, 18], 30), 'clear', false),
      opaque(boxShape([-4, -4, 2], [8, 8, 11], 30), [0.03, 0.03, 0.03]),
    ],
    floor: RW,
    dir: view(65, 24),
    mid: [0, 0, 9],
  },
];
it(
  'edges on new scenes, bottom edges and flat folds included',
  () => edgeTest(S, 'peel_edges2', 5_000_000, true),
  21_600_000,
);
