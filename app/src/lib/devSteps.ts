// The step examples of the `?dev` page: for each marking task the printed object as a 3D drawing (devScene.ts) and, for
// every point to click, the part it is on (base plate, pin, unit, tile), a one-sentence instruction that names that part
// first, and the colour group of its dot. The world position of every step is NOT defined here: it comes from the plate
// descriptor, i.e. the very corner list the scorer uses (`targets` and `checks`); this file only annotates it by index,
// and tests/unit/devSteps.test.ts checks that each annotated point is a real corner of the part it names.
import { cmykwPlan } from './calibration/v3/synth';
import type { PlateDescriptor, Slot } from './calibration/v3/clicks';
import { BASE_Z, ROOF_RUN, wedgeY0 } from './calibration/v3/layout';
import { pinPlace, piecePins, pinColours } from './calibration/v3/pins';
import type { PlateV3Plan, V3 } from './calibration/v3/types';
import { planBlackV, VGEOM, type BlackVPlan } from './calibration/blackV/plan';
import {
  box,
  roundedRect,
  xPrism,
  zPrism,
  type Orient,
  type Solid,
  type ViewSpec,
} from './devScene';
import { T1_BASE, T1_CHECK, T1_FIT, T1_UNITS, type T1Unit } from './devT1';
import type { Recipe } from './types';

/** The four colour groups of the dots (and what the legend says). */
export type DotKind = 'base' | 'pin' | 'unit' | 'ridge';
export const DOT_KINDS: Record<
  DotKind,
  { colour: string; legend: string; short: string }
> = {
  base: {
    colour: '#e8590c',
    legend: 'corner of the black base plate',
    short: 'Base plate corner',
  },
  pin: {
    colour: '#1c7ed6',
    legend: 'top corner of a reference pin or block',
    short: 'Pin top corner',
  },
  unit: {
    colour: '#2f9e44',
    legend: 'corner of a coloured unit or tile',
    short: 'Unit corner',
  },
  ridge: {
    colour: '#d6336c',
    legend: "end of a roof's ridge line",
    short: 'Roof ridge end',
  },
};

export interface DevStep {
  /** the corner the scorer expects, as given by the plate descriptor */
  world: V3;
  kind: DotKind;
  /** id of the solid (part) the point is a corner of */
  part: string;
  /** one sentence, the part first */
  text: string;
}
export interface DevSteps {
  solids: Solid[];
  view: ViewSpec;
  /** width of the close-up window, mm */
  zoomMm: number;
  /** fit steps then check steps, same order as the descriptor's targets then checks */
  steps: DevStep[];
  nFit: number;
  /** one line under the drawing */
  caption: string;
}

// ---- colours and words -------------------------------------------------------------------------------------------

const SOLO: Record<number, { hex: string; name: string }> = {
  1: { hex: '#1ba5dd', name: 'cyan' },
  2: { hex: '#d6338a', name: 'magenta' },
  3: { hex: '#f1dc3a', name: 'yellow' },
  4: { hex: '#262626', name: 'black' },
  5: { hex: '#f1f1ec', name: 'white' },
};
const rgbOf = (h: string): [number, number, number] => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const toHex = (c: number[]) =>
  '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** A plain colour word of an sRGB hex (for mixed units only; single filaments use their own name). */
export function colourWord(hexColour: string): string {
  const [r, g, b] = rgbOf(hexColour).map((v) => v / 255);
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.2) {
    if (l > 0.85) return 'white';
    if (l > 0.6) return 'light gray';
    if (l > 0.3) return 'gray';
    return l > 0.15 ? 'dark gray' : 'black';
  }
  let h =
    mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const base =
    h < 20 || h >= 345
      ? 'red'
      : h < 45
        ? 'orange'
        : h < 70
          ? 'yellow'
          : h < 160
            ? 'green'
            : h < 200
              ? 'cyan'
              : h < 255
                ? 'blue'
                : h < 290
                  ? 'purple'
                  : 'pink';
  return l > 0.72 ? `pale ${base}` : l < 0.3 ? `dark ${base}` : base;
}

/** The look of a recipe: its colour on the screen and a plain name. */
export function recipeLook(r: Recipe): { hex: string; word: string } {
  if (r.slots.length === 1) {
    const s = SOLO[r.slots[0]];
    return { hex: s.hex, word: s.name };
  }
  const c = [0, 0, 0];
  r.slots.forEach((s, i) => {
    const v = rgbOf(SOLO[s].hex);
    for (let k = 0; k < 3; k++) c[k] += v[k] * r.ratios[i];
  });
  const hx = toHex(c);
  return { hex: hx, word: `${colourWord(hx)} mixed` };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const mm = (v: number) => `${Math.round(v * 10) / 10} mm`;

const BASE_FILL = '#454552';
const K_FILL = SOLO[4].hex;
const W_FILL = SOLO[5].hex;
const pinFill = (c: 'K' | 'W') => (c === 'K' ? K_FILL : W_FILL);
const pinWord = (c: 'K' | 'W') => (c === 'K' ? 'black' : 'white');

/** "White pin 1 of 9, at the left end of the row" / "Black pin 2 of 9, counting from the left". */
function pinRef(local: number, cols: ('K' | 'W')[]): string {
  const w = cap(pinWord(cols[local]));
  const n = `${w} pin ${local + 1} of ${cols.length}`;
  if (local === 0) return `${n}, at the left end of the row`;
  if (local === cols.length - 1) return `${n}, at the right end of the row`;
  return `${n}, counting from the left`;
}

// ---- plate A' (rows A and B, wedge C) -----------------------------------------------------------------------------

function rowSolids(plan: PlateV3Plan, piece: number): Solid[] {
  const pc = plan.pieces[piece];
  const g = plan.geometry;
  const out: Solid[] = [
    box(
      'base',
      'base',
      BASE_FILL,
      pc.base.x0,
      pc.base.x1,
      pc.base.y0,
      pc.base.y1,
      0,
      BASE_Z,
    ),
  ];
  const section = (y: number): [number, number][] => [
    [y, BASE_Z],
    [y + g.ud, BASE_Z],
    [y + g.ud, g.zTop],
    [y + ROOF_RUN, g.zTop],
    [y, g.zRF],
  ];
  piecePins(plan, piece).forEach((k, j) => {
    const p = pinPlace(plan, k);
    out.push(
      xPrism(
        `pin${j}`,
        'pin',
        pinFill(p.colour),
        p.x0,
        p.x0 + p.w,
        section(p.y0),
      ),
    );
  });
  pc.units.forEach((ui, j) => {
    const u = plan.units[ui];
    out.push(
      xPrism(
        `unit${j}`,
        'unit',
        recipeLook(u.recipe).hex,
        u.x0,
        u.x0 + g.uw,
        section(u.y0),
      ),
    );
  });
  return out;
}

function wedgeSolids(plan: PlateV3Plan, piece: number): Solid[] {
  const pc = plan.pieces[piece];
  const g = plan.geometry;
  const ym = (pc.base.y0 + pc.base.y1) / 2;
  const out: Solid[] = [
    box(
      'baseK',
      'base',
      K_FILL,
      pc.base.x0,
      pc.base.x1,
      pc.base.y0,
      ym,
      0,
      g.sbase,
    ),
    box(
      'baseW',
      'base',
      W_FILL,
      pc.base.x0,
      pc.base.x1,
      ym,
      pc.base.y1,
      0,
      g.sbase,
    ),
  ];
  plan.wedge.forEach((grp, gi) => {
    const y0 = wedgeY0(plan, grp.row);
    grp.tiles.forEach((t, ti) => {
      if (t <= 0) return;
      out.push(
        box(
          `g${gi}t${ti}`,
          'unit',
          SOLO[grp.slot]?.hex ?? '#888888',
          grp.x0 + ti * g.tile,
          grp.x0 + (ti + 1) * g.tile,
          y0,
          y0 + g.sd,
          g.sbase,
          g.sbase + t,
        ),
      );
    });
  });
  return out;
}

const ELEV_F = 22;
const ELEV_T = 62;

function plateAScene(
  plan: PlateV3Plan,
  slot: Slot,
  worlds: V3[],
  checks: V3[],
  orient: Orient,
): DevSteps | null {
  const pc = plan.pieces[slot.piece];
  const g = plan.geometry;
  if (worlds.length !== 6 || checks.length !== 2) return null;
  const mk = (list: V3[], kinds: [DotKind, string, string][]): DevStep[] =>
    list.map((world, i) => ({
      world,
      kind: kinds[i][0],
      part: kinds[i][1],
      text: kinds[i][2],
    }));
  if (pc.kind === 'wedge') {
    const solids = wedgeSolids(plan, slot.piece);
    const first = plan.wedge[0],
      last = plan.wedge[plan.wedge.length - 1];
    const fw = SOLO[first.slot]?.name ?? 'first',
      lw = SOLO[last.slot]?.name ?? 'last';
    const tti = g.steps - 1;
    const thick = Math.max(...first.tiles);
    const fit = mk(worlds, [
      [
        'base',
        'baseK',
        `Base strip under the tiles: its front-left corner, on the black half, at the ${fw} end.`,
      ],
      [
        'base',
        'baseK',
        `Base strip under the tiles: its front-right corner, on the black half, at the ${lw} end.`,
      ],
      [
        'base',
        'baseW',
        `Base strip under the tiles: its back-right corner, on the white half, at the ${lw} end.`,
      ],
      [
        'base',
        'baseW',
        `Base strip under the tiles: its back-left corner, on the white half, at the ${fw} end.`,
      ],
      [
        'unit',
        `g0t${tti}`,
        `Thickest ${fw} tile (the highest step of the ${fw} group, ${mm(thick)} thick): the front-left corner of its flat top, on the black half's side.`,
      ],
      [
        'unit',
        `g${plan.wedge.length - 1}t${tti}`,
        `Thickest ${lw} tile (the highest step of the ${lw} group): the front-right corner of its flat top, on the black half's side.`,
      ],
    ]);
    const chk = mk(checks, [
      [
        'base',
        'baseK',
        `Base strip under the tiles: the point on its outer edge where the black half meets the white half, at the ${fw} end.`,
      ],
      [
        'base',
        'baseK',
        `Base strip under the tiles: the point on its outer edge where the black half meets the white half, at the ${lw} end.`,
      ],
    ]);
    return {
      solids,
      view: { orient, elev: ELEV_T },
      zoomMm: 36,
      steps: [...fit, ...chk],
      nFit: fit.length,
      caption:
        'Wedge strip from above, tilted a little to show the tile heights',
    };
  }
  const solids = rowSolids(plan, slot.piece);
  const cols = pinColours(g.pinLayout, pc.units.length);
  const n = pc.units.length;
  const look = (j: number) => recipeLook(plan.units[pc.units[j]].recipe).word;
  if (slot.view === 'F') {
    const U1 = `First coloured unit from the left (${look(0)})`;
    const Un = `Last coloured unit, at the right end (${look(n - 1)})`;
    const wall = mm(g.zRF - BASE_Z);
    const fit = mk(worlds, [
      [
        'unit',
        'unit0',
        `${U1}: the bottom-left corner of its front face, where its wall meets the top of the black base plate (the border with the ${pinWord(cols[0])} pin on its left).`,
      ],
      [
        'unit',
        'unit0',
        `${U1}: the left end of the top of its straight front wall (${wall} above the base), where the wall ends and the sloping roof begins.`,
      ],
      [
        'unit',
        `unit${n - 1}`,
        `${Un}: the bottom-right corner of its front face, where its wall meets the top of the black base plate (the border with the ${pinWord(cols[cols.length - 1])} pin on its right).`,
      ],
      [
        'unit',
        `unit${n - 1}`,
        `${Un}: the right end of the top of its straight front wall (${wall} above the base), where the wall ends and the sloping roof begins.`,
      ],
      [
        'ridge',
        'unit0',
        `${U1}: the left end of the roof's ridge line, the top edge of the sloping roof where it meets the flat top (not the far back edge of the flat top).`,
      ],
      [
        'ridge',
        `unit${n - 1}`,
        `${Un}: the right end of the roof's ridge line, the top edge of the sloping roof where it meets the flat top (not the far back edge of the flat top).`,
      ],
    ]);
    const thin =
      'The black front face is only 1 mm thick: aim at the top edge of that thin band, a little above the line where the plate meets the paper.';
    const chk = mk(checks, [
      [
        'base',
        'base',
        `Black base plate: the outer front corner at its left end (top face). ${thin}`,
      ],
      [
        'base',
        'base',
        `Black base plate: the outer front corner at its right end (top face). ${thin}`,
      ],
    ]);
    return {
      solids,
      view: { orient, elev: ELEV_F },
      zoomMm: 30,
      steps: [...fit, ...chk],
      nFit: fit.length,
      caption: 'Front of the piece, seen from the front and above',
    };
  }
  // T view, scheme v2: base front corners, then the first pin and the 7th pin (or the last one on a short row)
  const a = 0,
    c = Math.min(6, cols.length - 1);
  const front = 'on the side where the roofs slope down';
  const fit = mk(worlds, [
    [
      'base',
      'base',
      `Black base plate: its front-left corner (the outer corner of its top face, ${front}, at the left end of the piece).`,
    ],
    [
      'base',
      'base',
      `Black base plate: its front-right corner (the outer corner of its top face, ${front}, at the right end of the piece).`,
    ],
    [
      'ridge',
      `pin${a}`,
      `${pinRef(a, cols)}: the left end of its roof's ridge line, where the sloping front roof meets the flat top.`,
    ],
    [
      'pin',
      `pin${a}`,
      `${pinRef(a, cols)}: the back-left corner of its flat top (the far edge of the top, ${mm(g.ud)} behind the front).`,
    ],
    [
      'pin',
      `pin${c}`,
      `${pinRef(c, cols)}: the back-left corner of its flat top (the far edge of the top).`,
    ],
    [
      'ridge',
      `pin${c}`,
      `${pinRef(c, cols)}: the right end of its roof's ridge line, where the sloping front roof meets the flat top.`,
    ],
  ]);
  const chk = mk(checks, [
    [
      'base',
      'base',
      'Black base plate: its back-left corner (top face), on the side away from the roofs. It is dark against the paper.',
    ],
    [
      'base',
      'base',
      'Black base plate: its back-right corner (top face), on the side away from the roofs. It is dark against the paper.',
    ],
  ]);
  return {
    solids,
    view: { orient, elev: ELEV_T },
    zoomMm: 34,
    steps: [...fit, ...chk],
    nFit: fit.length,
    caption:
      'The piece from above and a little in front. Front = the side where the roofs slope down',
  };
}

// ---- print V --------------------------------------------------------------------------------------------------------

function blackVSolids(plan: BlackVPlan, piece: number): Solid[] {
  const pc = plan.pieces[piece];
  const g = VGEOM;
  const u0 = plan.units[pc.units[0]];
  const ym = u0.yStrip + g.SD / 2;
  const out: Solid[] = [
    box(
      'base',
      'base',
      BASE_FILL,
      pc.base.x0,
      pc.base.x1,
      pc.base.y0,
      u0.yStrip,
      0,
      g.BASE_Z,
    ),
    box(
      'stripK',
      'strip',
      K_FILL,
      pc.base.x0,
      pc.base.x1,
      u0.yStrip,
      ym,
      0,
      g.SBASE,
    ),
    box(
      'stripW',
      'strip',
      W_FILL,
      pc.base.x0,
      pc.base.x1,
      ym,
      pc.base.y1,
      0,
      g.SBASE,
    ),
  ];
  pc.pins.forEach((pi, j) => {
    const p = plan.pins[pi];
    out.push(
      box(
        `pin${j}`,
        'pin',
        pinFill(p.colour),
        p.x0,
        p.x0 + p.w,
        u0.y0,
        u0.y0 + g.UD,
        g.Z0,
        g.Z_TOP,
      ),
    );
  });
  pc.units.forEach((ui, j) => {
    const u = plan.units[ui];
    out.push(
      box(
        `unit${j}`,
        'unit',
        recipeLook(u.recipe).hex,
        u.x0,
        u.x0 + g.COL * g.LOOPS.length,
        u.y0,
        u.y0 + g.UD,
        g.Z0,
        g.Z_TOP,
      ),
    );
  });
  return out;
}

function blackVScene(
  plan: BlackVPlan,
  plateId: 'V' | 'VF',
  slot: Slot,
  worlds: V3[],
  checks: V3[],
  orient: Orient,
): DevSteps | null {
  const pc = plan.pieces[slot.piece];
  const solids = blackVSolids(plan, slot.piece);
  const cols = pc.pins.map((i) => plan.pins[i].colour);
  const idxOf = (c: 'K' | 'W', last: boolean) =>
    last ? cols.lastIndexOf(c) : cols.indexOf(c);
  const k0 = idxOf('K', false),
    k1 = idxOf('K', true),
    w0 = idxOf('W', false),
    w1 = idxOf('W', true);
  const kf = `the first black pin (${k0 + 1} of ${cols.length} from the left)`,
    kl = `the last black pin (${k1 + 1} of ${cols.length} from the left)`,
    wf = `the first white pin (${w0 + 1} of ${cols.length} from the left)`,
    wl = `the last white pin (${w1 + 1} of ${cols.length} from the left)`;
  const mk = (list: V3[], rows: [DotKind, string, string][]): DevStep[] =>
    list.map((world, i) => ({
      world,
      kind: rows[i][0],
      part: rows[i][1],
      text: rows[i][2],
    }));
  const baseRows: [DotKind, string, string][] = [
    [
      'base',
      'base',
      'Black base plate: its front-left corner at the bottom, where the plate meets the table.',
    ],
    [
      'base',
      'base',
      'Black base plate: its front-left corner at the top, the top edge of the thin front face (1 mm above the table).',
    ],
    [
      'base',
      'base',
      'Black base plate: its front-right corner at the bottom, where the plate meets the table.',
    ],
    [
      'base',
      'base',
      'Black base plate: its front-right corner at the top, the top edge of the thin front face (1 mm above the table).',
    ],
  ];
  if (slot.view === 'F' && plateId === 'V') {
    const fit = mk(worlds, [
      ...baseRows,
      [
        'pin',
        `pin${k0}`,
        `${cap(kf)}: the top-left corner of its front face, seen against the background.`,
      ],
      [
        'pin',
        `pin${k1}`,
        `${cap(kl)}: the top-right corner of its front face, seen against the background.`,
      ],
    ]);
    const chk = mk(checks, [
      [
        'pin',
        `pin${k0}`,
        `${cap(kf)}: the top-right corner of its front face (the other top corner of the same pin).`,
      ],
      [
        'pin',
        `pin${k1}`,
        `${cap(kl)}: the top-left corner of its front face (the other top corner of the same pin).`,
      ],
    ]);
    return {
      solids,
      view: { orient, elev: 10 },
      zoomMm: 30,
      steps: [...fit, ...chk],
      nFit: fit.length,
      caption:
        'Front of print V, seen from the front, a little above the table',
    };
  }
  if (slot.view === 'F') {
    const back = 'at the back (the far edge of its flat top)';
    const fit = mk(worlds, [
      ...baseRows,
      ['pin', `pin${k0}`, `${cap(kf)}: its top corner on the left, ${back}.`],
      ['pin', `pin${k1}`, `${cap(kl)}: its top corner on the right, ${back}.`],
      ['pin', `pin${w0}`, `${cap(wf)}: its top corner on the left, ${back}.`],
      ['pin', `pin${w1}`, `${cap(wl)}: its top corner on the right, ${back}.`],
    ]);
    const foot = 'where the pin meets the black base plate';
    const chk = mk(checks, [
      [
        'pin',
        `pin${w0}`,
        `${cap(wf)}: the bottom-left corner of its front face, ${foot}.`,
      ],
      [
        'pin',
        `pin${w0}`,
        `${cap(wf)}: the bottom-right corner of its front face, ${foot}.`,
      ],
      [
        'pin',
        `pin${w1}`,
        `${cap(wl)}: the bottom-left corner of its front face, ${foot}.`,
      ],
      [
        'pin',
        `pin${w1}`,
        `${cap(wl)}: the bottom-right corner of its front face, ${foot}.`,
      ],
    ]);
    return {
      solids,
      view: { orient, elev: 28 },
      zoomMm: 30,
      steps: [...fit, ...chk],
      nFit: fit.length,
      caption: 'Front of print V, seen from the front and above the pin tops',
    };
  }
  // T
  const fit = mk(worlds, [
    [
      'base',
      'base',
      'Black base plate: its front-left corner (the corner of its top face, at the front, left end).',
    ],
    [
      'base',
      'base',
      'Black base plate: its front-right corner (the corner of its top face, at the front, right end).',
    ],
    [
      'base',
      'stripW',
      'Black and white base plate: its back-right corner, on the white half of the strip at the back.',
    ],
    [
      'base',
      'stripW',
      'Black and white base plate: its back-left corner, on the white half of the strip at the back.',
    ],
    [
      'pin',
      `pin${w0}`,
      `${cap(wf)}: the back-right corner of its flat top (the far edge, against the black base behind it).`,
    ],
    [
      'pin',
      `pin${w1}`,
      `${cap(wl)}: the back-left corner of its flat top (the far edge, against the black base behind it).`,
    ],
  ]);
  const chk = mk(checks, [
    [
      'base',
      'stripK',
      'Strip at the back of the plate: the point on its left edge where the black half meets the white half.',
    ],
    [
      'base',
      'stripK',
      'Strip at the back of the plate: the point on its right edge where the black half meets the white half.',
    ],
  ]);
  return {
    solids,
    view: { orient, elev: ELEV_T },
    zoomMm: 34,
    steps: [...fit, ...chk],
    nFit: fit.length,
    caption:
      'Print V from above and a little in front. Front = the side of the pins',
  };
}

// ---- print T1 -------------------------------------------------------------------------------------------------------

function t1Solids(): Solid[] {
  const B = T1_BASE;
  const out: Solid[] = [
    zPrism(
      'base',
      'base',
      BASE_FILL,
      roundedRect(B.x0, B.y0, B.x1, B.y1, B.r),
      0,
      B.z,
    ),
  ];
  for (const u of T1_UNITS as T1Unit[]) {
    const kind = u.kind === 'pad' ? 'pin' : 'unit';
    if (u.kind !== 'tile' || u.xsplit === undefined) {
      out.push(
        box(u.id, kind, u.fill as string, u.x0, u.x1, u.y0, u.y1, B.z, u.z1),
      );
      continue;
    }
    const [fk, fw] = u.fill as [string, string];
    out.push(
      box(`${u.id} K`, kind, fk, u.x0, u.xsplit, u.y0, u.y1, B.z, u.z1),
      box(`${u.id} W`, kind, fw, u.xsplit, u.x1, u.y0, u.y1, B.z, u.z1),
    );
  }
  return out;
}

function t1Scene(orient: Orient): DevSteps {
  const steps = [...T1_FIT, ...T1_CHECK].map((c) => ({
    world: c.world,
    kind: c.kind,
    part: c.part,
    text: c.text,
  }));
  return {
    solids: t1Solids(),
    view: { orient, elev: 58 },
    zoomMm: 44,
    steps,
    nFit: T1_FIT.length,
    caption: 'Print T1 from above, tilted a little to show the heights',
  };
}

// ---- entry ----------------------------------------------------------------------------------------------------------

/**
 * The example drawing and the step annotations of a task, or null when the plate/scheme has none (the page then shows the
 * plate's own labels). `worlds` and `checks` are the descriptor's own corner lists.
 */
export function devSteps(
  plateId: 'A' | 'V' | 'VF' | 'T1',
  descriptor: PlateDescriptor,
  slot: Slot,
  orient: Orient,
): DevSteps | null {
  const worlds = descriptor.targets(slot) ?? [];
  const checks = descriptor.checks(slot);
  if (plateId === 'T1') {
    const s = t1Scene(orient);
    return s.steps.length === worlds.length + checks.length ? s : null;
  }
  if (plateId === 'A') {
    if (descriptor.scheme && descriptor.scheme !== 'v2' && slot.view === 'T')
      return null;
    return plateAScene(cmykwPlan(), slot, worlds, checks, orient);
  }
  return blackVScene(planBlackV(), plateId, slot, worlds, checks, orient);
}

/** The steps' worlds equal the marker's (so the drawing and the text describe the corners that are scored). */
export function stepsMatch(s: DevSteps, worlds: V3[]): boolean {
  return (
    s.steps.length === worlds.length &&
    s.steps.every((st, i) =>
      st.world.every((v, k) => Math.abs(v - worlds[i][k]) < 1e-6),
    )
  );
}
