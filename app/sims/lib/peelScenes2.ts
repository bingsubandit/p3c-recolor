// The 12 scenes of peel_scenes2.sim.ts (run once on Dec 28; seen since).
import { box, cube, O, RK, RW, type Scene, tint, view } from './peelReference';

Object.assign(O, {
  blue: tint('#2850E0', 5),
  amber: tint('#FFB000', 5),
  rose: tint('#FF6FA0', 8),
  lime: tint('#9BE000', 5),
  smoke: tint('#808080', 5),
  dred: tint('#C01020', 2.5),
});
export const NEW: Scene[] = [
  {
    name: 'solid blue cube 12 on white',
    parts: [cube(-6, -6, 0, 12, 'blue', true)],
    floor: RW,
    dir: view(20, 40),
    through: [
      [0, 0, 6],
      [2, -1, 5],
      [-1, 2, 7],
    ],
  },
  {
    name: 'solid lime block 24x8x14 on black',
    parts: [box([-12, -4, 0], [24, 8, 14], 'lime', true)],
    floor: RK,
    dir: view(70, 25),
    through: [
      [0, 0, 7],
      [4, 0, 6],
      [-5, 1, 8],
    ],
  },
  {
    name: 'solid rose cube in a hollow amber cube on white',
    parts: [cube(-12, -12, 0, 24, 'amber'), cube(-5, -5, 6, 10, 'rose', true)],
    floor: RW,
    dir: view(15, 35),
    through: [
      [0, 0, 11],
      [1, 2, 10],
      [-1, -2, 12],
    ],
  },
  {
    name: 'solid dark red cube in a hollow clear cube on black',
    parts: [cube(-13, -13, 0, 26, 'clear'), cube(-4, -4, 8, 8, 'dred', true)],
    floor: RK,
    dir: view(25, 20),
    through: [
      [0, 0, 12],
      [1, 1, 11],
      [-1, -1, 13],
    ],
  },
  {
    name: 'solid amber cube before a hollow blue cube',
    parts: [cube(-14, -5, 0, 10, 'amber', true), cube(2, -8, 0, 16, 'blue')],
    floor: RW,
    dir: view(5, 12),
    through: [
      [-3, 0, 6],
      [-3, 2, 5],
      [-3, -2, 7],
    ],
  },
  {
    name: 'hollow smoke cube before a solid lime cube',
    parts: [cube(-20, -8, 0, 16, 'smoke'), cube(4, -6, 0, 12, 'lime', true)],
    floor: RW,
    dir: view(8, 18),
    through: [
      [0, 0, 7],
      [0, 2, 7],
      [0, -2, 8],
    ],
  },
  {
    name: 'clear shell, amber shell, blue core',
    parts: [
      cube(-18, -18, 0, 36, 'clear'),
      cube(-11, -11, 7, 22, 'amber'),
      cube(-4, -4, 14, 8, 'blue', true),
    ],
    floor: RW,
    dir: view(35, 30),
    through: [
      [0, 0, 18],
      [1, -1, 17],
      [-1, 1, 19],
    ],
  },
  {
    name: 'overlapping hollow rose and hollow blue cubes',
    parts: [cube(-14, -8, 0, 16, 'rose'), cube(-4, -7, 0, 14, 'blue')],
    floor: RW,
    dir: view(12, 28),
    through: [
      [0, 0, 7],
      [0, 2, 8],
      [0, -2, 6],
    ],
  },
  {
    name: 'solid clear cube with a solid dark red core on white',
    parts: [
      cube(-10, -10, 0, 20, 'clear', true),
      cube(-4, -4, 6, 8, 'dred', true),
    ],
    floor: RW,
    dir: view(22, 33),
    through: [
      [0, 0, 10],
      [1, 1, 9],
      [-1, -1, 11],
    ],
  },
  {
    name: 'hollow lime cube seen from below against the sky',
    parts: [cube(-9, -9, 50, 18, 'lime')],
    floor: RW,
    dir: view(20, -30),
    through: [
      [0, 0, 59],
      [2, 1, 58],
      [-2, -1, 60],
    ],
  },
  {
    name: 'solid rose plate 4 mm standing on black',
    parts: [box([-2, -25, 0], [4, 50, 30], 'rose', true)],
    floor: RK,
    dir: view(15, 22),
    through: [
      [0, 0, 15],
      [0, 5, 14],
      [0, -6, 16],
    ],
  },
  {
    name: 'three hollow cubes amber, rose, smoke in a row',
    parts: [
      cube(-24, -7, 0, 14, 'amber'),
      cube(-7, -7, 0, 14, 'rose'),
      cube(10, -7, 0, 14, 'smoke'),
    ],
    floor: RW,
    dir: view(6, 10),
    through: [
      [0, 0, 7],
      [0, 1, 6.5],
      [0, -1, 7.5],
    ],
  },
];
