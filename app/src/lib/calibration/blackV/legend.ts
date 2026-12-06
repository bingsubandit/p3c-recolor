// legend.md of print V: pieces, units, recipes, features, fit or held-out, positions.
import { VGEOM, blackVWindows, pieceExtent, type BlackVPlan } from './plan';

const mm = (v: number) => +v.toFixed(1);

export function blackVLegendMarkdown(
  plan: BlackVPlan,
  mixed: { slot: number; recipe: string }[],
): string {
  const g = VGEOM;
  const ws = blackVWindows(plan);
  const lines: string[] = [
    '# Print V (black physics plan, section 5.2): orientation pair',
    '',
    `Filaments (P3C): slot 1 Cyan (Snapmaker CMYK PLA), slot 2 Magenta (not used), slot 3 Yellow, **slot 4 OPAQUE Overture black**, slot 5 Bambu White. Mixed slots ${mixed.map((m) => `${m.slot} = ${m.recipe}`).join(', ')} print from slots 1, 3, 4, 5 (no extra spools).`,
    '',
    `Two pieces on one bed, each on its own plain K base with its own K and W reference pins, each photographed on its own (${plan.pieces.map((p) => `${p.id}: ${mm(p.base.x1 - p.base.x0)} x ${mm(p.base.y1 - p.base.y0)} mm`).join(', ')}; longest ${mm(Math.max(...plan.pieces.map(pieceExtent)))} mm, limit 130). Plate coordinates in mm (x along the row, y backwards from the front, z up; the bed origin offset is ${plan.origin.x}, ${plan.origin.y}).`,
    '',
    '## One unit',
    '',
    `A unit is one recipe, ${3 * g.COL} mm wide. **Front (photo F):** three vertical skin columns of ${g.COL} mm with 1, 2 and 3 loops (${plan.skinMm.join(', ')} mm of the recipe, the outer loops of the wall), each over a solid core ${g.UD - 1.26} to ${g.UD - 0.42} mm deep that is K from z ${g.Z0} to ${g.Z_SPLIT} and W from z ${g.Z_SPLIT} to ${g.Z_TOP} (one face shows both backings). Windows: ${g.WIN_FACE_W} mm wide, z ${g.WIN_K.join(' to ')} over K and z ${g.WIN_W.join(' to ')} over W (1.5 mm from the K|W split and from the ends). **Behind (photo T):** a flat strip ${g.COL * g.TILES.length} mm wide, ${g.SD} mm deep, of a K half (front) and a W half (back), each ${g.SBASE} mm thick on the bed, with a bare column and tiles of ${g.TILES.slice(1).join(', ')} mm of the recipe over both halves (plate v3 wedge geometry; windows ${g.WIN_TILE_W} mm wide, 1.7 to 4.0 mm either side of the K|W edge, statistic p30). The bare column is the K and W reference of the tiles (same orientation and height).`,
    '',
    `References: pins stand between and beside the units (alternating W ${g.PINW_W} mm, K ${g.PINW_K} mm, W at the left end), with the unit's face outline (flush front, z ${g.Z0} to ${g.Z_TOP}), solid W or K; each has a window at each band. Every unit has a K pin and a W pin next to it. The pins are the K and W references of the face windows; the bare strip column is the reference of the tile windows.`,
    '',
    '## Fit and held-out (rule fixed before printing, plan 5.0)',
    '',
    'Single-filament units and white-partner mixes of the one reference minority (K10 W90) are **fit** (piece V1); mixes with a translucent or coloured partner and every other minority are **held out** (piece V2). The rule does not depend on any measured value. V1 may be photographed and measured first; the V2 windows are measured only after the V1-fitted predictions are committed (`post-V1/README.md`). The shipped-model predictions (P0, `predictions-P0.json`) are written for all windows before any photo.',
    '',
    '## Units',
    '',
    '| # | Piece | Recipe | Slot | Split | Why | Face x (mm) | Strip x (mm) |',
    '|---|---|---|---|---|---|---|---|',
    ...plan.units.map(
      (u) =>
        `| ${u.index + 1} | ${plan.pieces[u.piece].id} | ${u.label} | ${u.slot} | ${u.split} | ${u.why} | ${mm(u.x0)} to ${mm(u.x0 + 3 * g.COL)} | ${mm(u.xTile0)} to ${mm(u.xTile0 + g.TILES.length * g.COL)} |`,
    ),
    '',
    `Front face y ${plan.units.map((u) => mm(u.y0)).filter((v, i, a) => a.indexOf(v) === i).join(', ')} mm per piece; strip front y ${plan.units.map((u) => mm(u.yStrip)).filter((v, i, a) => a.indexOf(v) === i).join(', ')} mm per piece.`,
    '',
    '## Pins',
    '',
    '| Pin | Piece | Colour | x (mm) | Width (mm) |',
    '|---|---|---|---|---|',
    ...plan.pins.map(
      (p) =>
        `| ${p.index} | ${plan.pieces[p.piece].id} | ${p.colour} | ${mm(p.x0)} | ${p.w} |`,
    ),
    '',
    `## Windows\n\n${ws.length} readout windows in \`windows.json\` (${ws.filter((w) => w.feature === 'skin').length} skin, ${ws.filter((w) => w.feature === 'tile').length} tile, ${ws.filter((w) => w.feature === 'pin').length} pin and ${ws.filter((w) => w.feature === 'bare').length} bare-half references). Ids: \`F:skinK|skinW:<unit>:<loops>\`, \`T:tileK|tileW:<unit>:<tile index>\`, \`F:pinLow|pinMid:<pin>\`, \`T:bareK|bareW:<unit>\`.`,
    '',
  ];
  return lines.join('\n');
}
