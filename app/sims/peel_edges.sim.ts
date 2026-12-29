// Test of the edges of see-through parts, and of opaque surfaces in them, for the peeled 3D view: `composeLit` with
// the ways of `peelTrace.ts` against the Monte Carlo of peelShapes.ts, on 14 scenes nobody has run. Registered before
// the run; one run; no tuning after it. Limits, those of the earlier tests: mean dE00 at most 5 and no scene above 12,
// for the edge rays and for the face rays separately. Rays are chosen by the geometry alone:
// edge: 0.1, 0.5 and 1 mm inside the silhouette (left, right, top) and 0.5 mm to both sides of an edge between two
// visible faces; face: a 3 x 3 grid over the silhouette, where 1.5 mm around is the same face.
import { it } from 'vitest';
import { edgeTest, type EdgeScene, opaque, see } from './lib/peelEdgeTest';
import { O, RK, RW, tint, view } from './lib/peelReference';
import {
  boxShape,
  cylinderShape,
  prismShape,
  sphereShape,
} from './lib/peelShapes';

Object.assign(O, {
  violet: tint('#7A3FE0', 5),
  honey: tint('#E8A020', 5),
  mint: tint('#40D0A0', 5),
  coral: tint('#FF5A45', 4),
  sky: tint('#50A8F0', 6),
  olive: tint('#8A9020', 5),
});
const S: EdgeScene[] = [
  {
    name: 'solid violet box',
    bodies: [see(boxShape([-8, -6, 0], [16, 12, 22], 20), 'violet')],
    floor: RW,
    dir: view(50, 30),
    mid: [0, 0, 11],
  },
  {
    name: 'hollow violet box',
    bodies: [see(boxShape([-8, -6, 0], [16, 12, 22], 20), 'violet', false)],
    floor: RW,
    dir: view(50, 30),
    mid: [0, 0, 11],
  },
  {
    name: 'solid clear box on black',
    bodies: [see(boxShape([-9, -9, 0], [18, 18, 12], 10), 'clear')],
    floor: RK,
    dir: view(40, 40),
    mid: [0, 0, 6],
  },
  {
    name: 'hollow clear box on black',
    bodies: [see(boxShape([-9, -9, 0], [18, 18, 12], 10), 'clear', false)],
    floor: RK,
    dir: view(40, 40),
    mid: [0, 0, 6],
  },
  {
    name: 'solid honey cylinder',
    bodies: [see(cylinderShape([0, 0, 0], 7, 24), 'honey')],
    floor: RW,
    dir: view(0, 20),
    mid: [0, 0, 12],
  },
  {
    name: 'hollow honey cylinder',
    bodies: [see(cylinderShape([0, 0, 0], 12, 18), 'honey', false)],
    floor: RW,
    dir: view(0, 35),
    mid: [0, 0, 9],
  },
  {
    name: 'solid mint sphere on black',
    bodies: [see(sphereShape([0, 0, 12], 9), 'mint')],
    floor: RK,
    dir: view(0, 30),
    mid: [0, 0, 12],
  },
  {
    name: 'solid coral five-sided prism',
    bodies: [see(prismShape([0, 0, 0], 9, 16, 5, 7), 'coral')],
    floor: RW,
    dir: view(25, 25),
    mid: [0, 0, 8],
  },
  {
    name: 'hollow sky eight-sided prism',
    bodies: [see(prismShape([0, 0, 0], 11, 20, 8, 5), 'sky', false)],
    floor: RW,
    dir: view(25, 25),
    mid: [0, 0, 10],
  },
  {
    name: 'solid sky box with an opaque red core',
    bodies: [
      see(boxShape([-10, -10, 0], [20, 20, 20], 15), 'sky'),
      opaque(boxShape([-4, -4, 5], [8, 8, 9], 15), [0.6, 0.08, 0.05]),
    ],
    floor: RW,
    dir: view(50, 28),
    mid: [0, 0, 10],
  },
  {
    name: 'solid clear cylinder with an opaque green core',
    bodies: [
      see(cylinderShape([0, 0, 0], 11, 22), 'clear'),
      opaque(cylinderShape([0, 0, 6], 5, 10), [0.1, 0.5, 0.15]),
    ],
    floor: RW,
    dir: view(10, 20),
    mid: [0, 0, 11],
  },
  {
    name: 'solid coral box on an opaque white base',
    bodies: [
      see(boxShape([-9, -9, 5], [18, 18, 10], 25), 'coral'),
      opaque(boxShape([-9, -9, 0], [18, 18, 5], 25), [0.8, 0.8, 0.78], 324),
    ],
    floor: RK,
    dir: view(60, 35),
    mid: [0, 0, 10],
  },
  {
    name: 'hollow mint box with an opaque orange core',
    bodies: [
      see(boxShape([-11, -11, 0], [22, 22, 22], 12), 'mint', false),
      opaque(cylinderShape([0, 0, 2], 5, 14), [0.8, 0.3, 0.05]),
    ],
    floor: RW,
    dir: view(45, 25),
    mid: [0, 0, 11],
  },
  {
    name: 'solid olive box past the layer limit, behind three clear sheets in a hollow clear box',
    bodies: [
      see(boxShape([-22, -14, 0], [44, 28, 24]), 'clear', false),
      ...[0, 1, 2].map((i) =>
        see(boxShape([-18 + 4 * i, -9, 3], [1, 18, 18]), 'clear'),
      ),
      see(boxShape([-5, -9, 3], [15, 18, 18]), 'olive'),
    ],
    floor: RW,
    dir: view(12, 12),
    mid: [2, 0, 12],
    of: 4,
  },
];
it(
  'edges and opaque surfaces on new scenes',
  () => edgeTest(S, 'peel_edges', 900000, false),
  21_600_000,
);
