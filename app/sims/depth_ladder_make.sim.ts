// Builds the depth-ladder print (project/test-prints/depth-ladder/): one row, K | cell | W | cell | ... | K,
// Y and W cells (10 x 10 mm face) at depths 3, 6, 10, 20 mm, reference strips of the card (K 3 mm, W 6 mm, depth 10 mm)
// on one black foot. Same exporter, process and flush settings as the calibration card (src/lib/calibration/card.ts).
// Run: SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/depth_ladder_make.sim.ts
import { it } from 'vitest';
import fs from 'node:fs';
import { Soup, prismXY } from '../src/lib/strip';
import {
  exportP3C,
  TEST_PRINT_PROJECT_OVERRIDES,
} from '../src/lib/threemf/export';
import { encodePaint } from '../src/lib/threemf/paint';
import { assignmentFor } from '../src/lib/optimizer';
import { bedCenter } from '../src/lib/textured';
import { soupMesh, CARD } from '../src/lib/calibration/card';
import type { TexturedRaw } from '../src/lib/textured/types';
import type { LoadedModel } from '../src/lib/types';

const Y = 3,
  K = 4,
  W = 5; // filament slots of the P3C set
const CELL = 10; // face width and height, mm
const K_W = 3,
  W_W = 6; // strip widths of the card
const STRIP_DEPTH = 10; // strips as on the card
const DEPTHS = [3, 6, 10, 20];
const FOOT_T = 1.5,
  FOOT_FRONT = 10,
  FOOT_BACK = 10,
  FOOT_SIDE = 4;
// states: 1 Y cells, 2 W cells, 3 K strips, 4 W strips, 5 foot
const ST = { Y: 1, W: 2, K: 3, WS: 4, foot: 5 };

it('depth ladder 3mf', async () => {
  const cells: { name: string; state: number; depth: number }[] = [];
  for (const d of DEPTHS) {
    cells.push({ name: `Y depth ${d}`, state: ST.Y, depth: d });
    cells.push({ name: `W depth ${d}`, state: ST.W, depth: d });
  }
  // strips: K W K W K W K W K (cells + 1), left to right
  const items: {
    kind: 'strip' | 'cell';
    u0: number;
    u1: number;
    depth: number;
    state: number;
    name: string;
  }[] = [];
  let u = 0;
  for (let i = 0; i <= cells.length; i++) {
    const k = i % 2 === 0;
    const w = k ? K_W : W_W;
    items.push({
      kind: 'strip',
      u0: u,
      u1: u + w,
      depth: STRIP_DEPTH,
      state: k ? ST.K : ST.WS,
      name: `${k ? 'K' : 'W'} strip ${i + 1}`,
    });
    u += w;
    if (i < cells.length) {
      const c = cells[i];
      items.push({
        kind: 'cell',
        u0: u,
        u1: u + CELL,
        depth: c.depth,
        state: c.state,
        name: `cell ${i + 1} ${c.name}`,
      });
      u += CELL;
    }
  }
  const width = u;
  const maxD = Math.max(...DEPTHS);
  const footW = width + 2 * FOOT_SIDE,
    footD = FOOT_FRONT + maxD + FOOT_BACK;
  const [bx, by] = bedCenter();
  const yFace = by - maxD / 2; // face plane; every cell and strip starts here, deeper ones reach further back
  const x0 = bx - width / 2;
  const s = new Soup();
  s.begin('foot', ST.foot);
  prismXY(
    s,
    [
      [bx - footW / 2, yFace - FOOT_FRONT],
      [bx + footW / 2, yFace - FOOT_FRONT],
      [bx + footW / 2, yFace + maxD + FOOT_BACK],
      [bx - footW / 2, yFace + maxD + FOOT_BACK],
    ],
    0,
    FOOT_T,
    ST.foot,
  );
  for (const it2 of items) {
    s.begin(it2.name, it2.state);
    prismXY(
      s,
      [
        [x0 + it2.u0, yFace],
        [x0 + it2.u1, yFace],
        [x0 + it2.u1, yFace + it2.depth],
        [x0 + it2.u0, yFace + it2.depth],
      ],
      FOOT_T,
      FOOT_T + CELL,
      it2.state,
    );
  }
  const mesh = soupMesh(s);
  const asg = [
    assignmentFor(ST.Y, { slots: [Y], ratios: [1] }),
    assignmentFor(ST.W, { slots: [W], ratios: [1] }),
    assignmentFor(ST.K, { slots: [K], ratios: [1] }),
    assignmentFor(ST.WS, { slots: [W], ratios: [1] }),
    assignmentFor(ST.foot, { slots: [K], ratios: [1] }),
  ];
  const raw: TexturedRaw = {
    kind: 'textured',
    verts: mesh.verts,
    tris: mesh.tris,
    nSource: ST.foot,
    paint: Array.from(mesh.states, (st) => encodePaint({ state: st })),
    dominantState: ST.foot,
    parts: mesh.parts,
    settings: {},
  };
  const model: LoadedModel = {
    positions: mesh.positions,
    states: mesh.states,
    usedExtruders: [...new Set(mesh.states)].sort((a, b) => a - b),
    sourcePalette: asg.map((a) => a.previewHex),
    raw,
  };
  const bytes = await exportP3C(model, asg, {
    projectOverrides: { ...TEST_PRINT_PROJECT_OVERRIDES },
  });
  const dir = process.env.SIM_OUT ?? '.';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/P3C depth ladder.3mf`, bytes);
  fs.writeFileSync(
    `${dir}/layout.json`,
    JSON.stringify(
      {
        widthMm: width,
        footMm: [footW, footD],
        cardKStrip: CARD.kStripW,
        items: items.map((i) => ({ ...i, u0: i.u0, u1: i.u1 })),
      },
      null,
      1,
    ),
  );
  console.log('width', width, 'foot', footW, footD);
});
