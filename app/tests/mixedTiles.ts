// Generated test model for the Bambu Studio mixed-filament limit (64 mixed + physical, 96 in total):
// a plate of N small closed box tiles on a grid, each its own part with its own source extruder, so
// each tile can get its own mixed slot. Pieces stay under 130 mm (8 x 8 tiles of 10 mm at a 12 mm pitch).
import type { TexturedRaw } from '../src/lib/textured/types';
import type { ColorAssignment, LoadedModel } from '../src/lib/types';

const TILE = 10;
const PITCH = 12;
const HEIGHT = 2;

/** Closed box (12 outward-facing triangles) appended to `verts`/`tris`. */
function box(
  verts: number[],
  tris: number[],
  x0: number,
  y0: number,
  w: number,
  h: number,
) {
  const b = verts.length / 3;
  const x1 = x0 + w,
    y1 = y0 + w;
  for (const z of [0, h])
    verts.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z);
  tris.push(
    ...[
      [0, 2, 1],
      [0, 3, 2],
      [4, 5, 6],
      [4, 6, 7],
      [0, 1, 5],
      [0, 5, 4],
      [1, 2, 6],
      [1, 6, 5],
      [2, 3, 7],
      [2, 7, 6],
      [3, 0, 4],
      [3, 4, 7],
    ].flatMap((t) => t.map((i) => b + i)),
  );
}

/** A plate of `n` tiles (<= 64 per 8 x 8 piece grid, rows of 8), tile k is source extruder k + 1. */
export function tilePlate(n: number): LoadedModel {
  const verts: number[] = [];
  const tris: number[] = [];
  const parts: NonNullable<TexturedRaw['parts']> = [];
  const cols = 8;
  const rows = Math.ceil(n / cols);
  const ox = 128 - ((cols - 1) * PITCH + TILE) / 2;
  const oy = 128 - ((rows - 1) * PITCH + TILE) / 2;
  for (let k = 0; k < n; k++) {
    const first = tris.length / 3;
    box(
      verts,
      tris,
      ox + (k % cols) * PITCH,
      oy + Math.floor(k / cols) * PITCH,
      TILE,
      HEIGHT,
    );
    parts.push({ name: `tile ${k + 1}`, state: k + 1, first, count: 12 });
  }
  const raw: TexturedRaw = {
    kind: 'textured',
    verts: new Float32Array(verts),
    tris: new Uint32Array(tris),
    paint: [],
    nSource: n,
    dominantState: 1,
    parts,
    settings: {
      wall_loops: '3',
      sparse_infill_density: '100%',
      top_shell_layers: '20',
      bottom_shell_layers: '20',
    },
  };
  const positions = new Float32Array(tris.length * 3);
  tris.forEach((v, i) => positions.set(verts.slice(v * 3, v * 3 + 3), i * 3));
  const used = Array.from({ length: n }, (_, k) => k + 1);
  return {
    positions,
    states: new Uint16Array(tris.length / 3).map(
      (_, t) => Math.floor(t / 12) + 1,
    ),
    sourcePalette: used.map(() => '#808080'),
    usedExtruders: used,
    raw,
  };
}

/** `n` distinct two-component mixes of physical slots 1..5, ratios in 10% steps. */
export function distinctMixes(n: number): ColorAssignment[] {
  const out: ColorAssignment[] = [];
  for (let pct = 10; pct <= 90 && out.length < n; pct += 10)
    for (let a = 1; a <= 5 && out.length < n; a++)
      for (let b = a + 1; b <= 5 && out.length < n; b++)
        out.push({
          sourceExtruder: out.length + 1,
          recipe: { slots: [a, b], ratios: [pct / 100, 1 - pct / 100] },
          previewHex: '#808080',
        });
  if (out.length < n) throw new Error(`only ${out.length} distinct mixes`);
  return out;
}
