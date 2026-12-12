// Test print T1 as PRINTED (Amendment 1 of project/test-prints/T1/preregistration.md: the printer had magenta and
// yellow swapped, so slot 3 printed magenta and the mixed slot 6 printed Y30W70). Geometry from
// project/test-prints/T1/layout.json (bed mm, tests/unit/devT1.test.ts compares the two). The dev page marks the
// camera fit corners and draws the preregistered windows as geometry only (no value is read here).
import { cameraCentre } from './calibration/v3/camera';
import type {
  PlateDescriptor,
  Slot,
  WindowQuad,
} from './calibration/v3/clicks';
import type { CameraModel, V3 } from './calibration/v3/types';

export const T1_BASE = {
  x0: 63.5,
  y0: 102,
  x1: 192.5,
  y1: 154,
  /** corner radius of the K base */
  r: 4,
  /** top of the 1 mm base */
  z: 1,
} as const;

export type T1Kind = 'cap' | 'pad' | 'tile';
export interface T1Unit {
  /** the label as printed; also the unit label of `shadowed` in the clicks file */
  id: string;
  kind: T1Kind;
  /** 0 = the cap row (y 106-120, with the tall column), 1 = the tile row (y 136-150) */
  row: 0 | 1;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** z of the top face, mm */
  z1: number;
  /** tiles: the x of the seam between the K half (x0 side) and the W half */
  xsplit?: number;
  /** colour of the top as printed (diagram only); tiles: [K half, W half] */
  fill: string | [string, string];
  /** what it looks like in the photo, for the instructions */
  look: string;
}
const KF = '#2a2a2a',
  WF = '#f4f4ef',
  MF = '#d6338a',
  CF = '#1ba5dd',
  YF = '#e9e48a';
export const T1_UNITS: T1Unit[] = [
  {
    id: 'K pad row 1',
    kind: 'pad',
    row: 0,
    x0: 67.5,
    x1: 81.5,
    y0: 106,
    y1: 120,
    z1: 6,
    fill: KF,
    look: 'black block',
  },
  {
    id: 'cap M',
    kind: 'cap',
    row: 0,
    x0: 83.5,
    x1: 97.5,
    y0: 106,
    y1: 120,
    z1: 12.6,
    fill: MF,
    look: 'magenta cube',
  },
  {
    id: 'cap C',
    kind: 'cap',
    row: 0,
    x0: 99.5,
    x1: 113.5,
    y0: 106,
    y1: 120,
    z1: 12.6,
    fill: CF,
    look: 'cyan cube',
  },
  {
    id: 'cap Y30W70',
    kind: 'cap',
    row: 0,
    x0: 115.5,
    x1: 129.5,
    y0: 106,
    y1: 120,
    z1: 12.6,
    fill: YF,
    look: 'pale yellow cube',
  },
  {
    id: 'cap M cavity 6',
    kind: 'cap',
    row: 0,
    x0: 131.5,
    x1: 145.5,
    y0: 106,
    y1: 120,
    z1: 8.6,
    fill: MF,
    look: 'short magenta block',
  },
  {
    id: 'W pad row 1',
    kind: 'pad',
    row: 0,
    x0: 147.5,
    x1: 161.5,
    y0: 106,
    y1: 120,
    z1: 6,
    fill: WF,
    look: 'white block',
  },
  {
    id: 'cap M cavity 18',
    kind: 'cap',
    row: 0,
    x0: 174.5,
    x1: 188.5,
    y0: 106,
    y1: 120,
    z1: 20.6,
    fill: MF,
    look: 'the tall magenta column',
  },
  {
    id: 'K pad row 2',
    kind: 'pad',
    row: 1,
    x0: 72,
    x1: 86,
    y0: 136,
    y1: 150,
    z1: 6,
    fill: KF,
    look: 'black block',
  },
  {
    id: 'swap M cap over C',
    kind: 'cap',
    row: 1,
    x0: 88,
    x1: 102,
    y0: 136,
    y1: 150,
    z1: 12.6,
    fill: MF,
    look: 'cube with a magenta top and cyan sides',
  },
  {
    id: 'tile M',
    kind: 'tile',
    row: 1,
    x0: 104,
    x1: 124,
    y0: 136,
    y1: 150,
    z1: 6,
    xsplit: 114,
    fill: ['#7a2c58', MF],
    look: 'magenta tile, darker over its black half',
  },
  {
    id: 'tile C',
    kind: 'tile',
    row: 1,
    x0: 126,
    x1: 146,
    y0: 136,
    y1: 150,
    z1: 6,
    xsplit: 136,
    fill: ['#1d5f7c', CF],
    look: 'cyan tile, darker over its black half',
  },
  {
    id: 'tile Y30W70',
    kind: 'tile',
    row: 1,
    x0: 148,
    x1: 168,
    y0: 136,
    y1: 150,
    z1: 6,
    xsplit: 158,
    fill: ['#8f9363', YF],
    look: 'pale yellow tile, darker over its black half',
  },
  {
    id: 'W pad row 2',
    kind: 'pad',
    row: 1,
    x0: 170,
    x1: 184,
    y0: 136,
    y1: 150,
    z1: 6,
    fill: WF,
    look: 'white block',
  },
];
export const T1_UNIT_IDS = T1_UNITS.map((u) => u.id);

/** The K base corners are rounded (radius 4): the clicked point is the outermost point of the arc, on the diagonal. */
export const ARC_INSET = T1_BASE.r * (1 - Math.SQRT1_2);
const B = T1_BASE;
const arc = (xEnd: 'x0' | 'x1', yEnd: 'y0' | 'y1'): V3 => [
  xEnd === 'x0' ? B.x0 + ARC_INSET : B.x1 - ARC_INSET,
  yEnd === 'y0' ? B.y0 + ARC_INSET : B.y1 - ARC_INSET,
  B.z,
];

export interface T1Corner {
  world: V3;
  /** one sentence, the part first */
  text: string;
  /** colour group of the example dot */
  kind: 'base' | 'pin' | 'unit';
  /** id of the part it is a corner of: 'base', a unit id, or `${tile id} K|W` for the half of a tile */
  part: string;
}
/**
 * The fit corners, in click order. "Black-block end" = the end of the rows with the black blocks; "tall-column end" =
 * the other end; "outer long edge" = the long edge of a row away from the other row. The part is named first.
 */
export const T1_FIT: T1Corner[] = [
  {
    world: arc('x0', 'y0'),
    kind: 'base',
    part: 'base',
    text: 'Black base plate: the rounded corner at the black-block end, on the side of the row with the tall column. Click the outermost point of the curve (halfway round it).',
  },
  {
    world: arc('x1', 'y1'),
    kind: 'base',
    part: 'base',
    text: 'Black base plate: the rounded corner at the tall-column end, on the side of the tile row. Click the outermost point of the curve.',
  },
  {
    world: arc('x0', 'y1'),
    kind: 'base',
    part: 'base',
    text: 'Black base plate: the rounded corner at the black-block end, on the side of the tile row. Click the outermost point of the curve.',
  },
  {
    world: [161.5, 106, 6],
    kind: 'pin',
    part: 'W pad row 1',
    text: 'White block in the row with the tall column (the one just before the gap and the tall column): its top corner at the tall-column end, on the outer long edge. Click the corner of the flat top, not the foot.',
  },
  {
    world: [147.5, 120, 6],
    kind: 'pin',
    part: 'W pad row 1',
    text: 'The same white block: its top corner at the black-block end, on the side of the tile row. Click the corner of the flat top.',
  },
  {
    world: [83.5, 106, 12.6],
    kind: 'unit',
    part: 'cap M',
    text: 'First magenta cube after the black block, in the row with the tall column: its top corner at the black-block end, on the outer long edge. Click the corner of the flat top, not the foot.',
  },
  {
    world: [168, 150, 6],
    kind: 'unit',
    part: 'tile Y30W70 W',
    text: 'Pale yellow tile in the tile row: its top corner at the white end of the tile, on the outer long edge. Click the corner of the flat top.',
  },
  {
    world: [88, 150, 12.6],
    kind: 'unit',
    part: 'swap M cap over C',
    text: 'Cube with the magenta top and cyan sides, in the tile row: its top corner at the black-block end, on the outer long edge. Click the corner of the flat top, not the foot.',
  },
];
/** Held-out check corners (not used in the fit). */
export const T1_CHECK: T1Corner[] = [
  {
    world: [188.5, 120, 20.6],
    kind: 'unit',
    part: 'cap M cavity 18',
    text: 'Tall magenta column: its top corner at the far end (away from the black blocks), on the side of the tile row. Click the corner of the flat top.',
  },
  {
    world: [145.5, 120, 8.6],
    kind: 'unit',
    part: 'cap M cavity 6',
    text: 'Short magenta block next to the white block, in the row with the tall column: its top corner at the white-block end, on the side of the tile row.',
  },
  {
    world: [113.5, 120, 12.6],
    kind: 'unit',
    part: 'cap C',
    text: 'Cyan cube in the row with the tall column: its top corner at the end towards the pale yellow cube, on the side of the tile row.',
  },
];

const quad = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
): [V3, V3, V3, V3] => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];
/**
 * The registered windows (preregistration.md "Measurement"), as geometry: cap, swap and pad units a centred 8 x 8 mm
 * (3 mm inset from every edge); tile halves 5.5 x 8 mm (seam inset 3 mm, outer edge inset 1.5 mm, front and back
 * inset 3 mm). Window ids: the unit id; for a tile `${id} K` and `${id} W` (the half over the K or the W block).
 */
export function t1Windows(): WindowQuad[] {
  const out: WindowQuad[] = [];
  for (const u of T1_UNITS) {
    if (u.kind !== 'tile') {
      out.push({
        id: u.id,
        kind: 'top',
        corners3d: quad(u.x0 + 3, u.y0 + 3, u.x1 - 3, u.y1 - 3, u.z1),
      });
      continue;
    }
    out.push(
      {
        id: `${u.id} K`,
        kind: 'tile',
        corners3d: quad(u.x0 + 1.5, u.y0 + 3, u.xsplit! - 3, u.y1 - 3, u.z1),
      },
      {
        id: `${u.id} W`,
        kind: 'tile',
        corners3d: quad(u.xsplit! + 3, u.y0 + 3, u.x1 - 1.5, u.y1 - 3, u.z1),
      },
    );
  }
  return out;
}

export const T1_SLOT: Slot = {
  key: 'T1_T',
  pieceId: 'T1',
  piece: 0,
  view: 'T',
};

export function t1Descriptor(): PlateDescriptor {
  return {
    id: 'T1',
    name: 'Test print T1 (as printed)',
    slots: [T1_SLOT],
    targets: () => T1_FIT.map((c) => c.world),
    targetLabels: () => T1_FIT.map((c) => c.text),
    checks: () => T1_CHECK.map((c) => c.world),
    checkLabels: () => T1_CHECK.map((c) => c.text),
    windows: () => t1Windows(),
  };
}

/** What the CornerDiagram draws of the print (the base and the units from above, in bed mm). */
export function t1Plan() {
  return {
    base: { x0: B.x0, y0: B.y0, x1: B.x1, y1: B.y1 },
    units: T1_UNITS.map((u) => ({
      id: u.id,
      x0: u.x0,
      x1: u.x1,
      y0: u.y0,
      y1: u.y1,
      xsplit: u.xsplit,
      fill: u.fill,
    })),
  };
}
export type T1Plan = ReturnType<typeof t1Plan>;

/**
 * Tilt of a fitted camera, degrees: the angle between the line from the camera centre to the centre of the base and the
 * normal of the print plane (0 = looking straight down). From the camera fit alone (preregistration, Amendment 1:
 * primary photo rule).
 */
export function cameraTiltDeg(cam: CameraModel): number {
  const c = cameraCentre(cam);
  const t: V3 = [(B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2, B.z];
  const d = [c[0] - t[0], c[1] - t[1], c[2] - t[2]];
  return (Math.acos(d[2] / Math.hypot(d[0], d[1], d[2])) * 180) / Math.PI;
}

export const T1_SHADOW_STEP = {
  question:
    "Is any unit's top in a shadow (from the tall column or anything else)?",
  instruction:
    'Tap each shadowed unit. If none is, press "No shadow". Judge by eye from the photo; do not measure anything.',
};
