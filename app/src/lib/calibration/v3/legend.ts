// Printed instructions for the v3 plate: what is on it, how to print it and how to photograph it.
import { recipeText, slotName } from '../../optimizer';
import { getActivePrinter } from '../../printers';
import type { PlateV3Plan } from './types';

export function calibrationLegendV3Markdown(plan: PlateV3Plan): string {
  const g = plan.geometry;
  const printer = getActivePrinter();
  const name = printer.builtin ? 'P3C' : printer.name;
  const kName = slotName(plan.refK),
    wName = slotName(plan.refW);
  const nu = plan.units.length;
  const hasSub = plan.units.some((u) =>
    u.recipe.ratios.some((r) => r > 0 && r < 0.1),
  );
  const rows = plan.pieces.filter((p) => p.kind === 'row');
  const wedgePiece = plan.pieces.find((p) => p.kind === 'wedge');
  const alt = g.pinLayout === 'alternate';
  const lines = [
    `# ${name} calibration plate v3`,
    '',
    `Filaments: ${plan.available.map((s) => slotName(s)).join(', ')}. The plate is ${plan.pieces.length} separate pieces on one bed, each photographed on its own: ${rows.map((p) => `piece ${p.id} (${p.units.length} probe units, base ${(p.base.x1 - p.base.x0).toFixed(1)} x ${(p.base.y1 - p.base.y0).toFixed(1)} mm)`).join(', ')}${wedgePiece ? ` and piece ${wedgePiece.id} (the wedge strip, ${(wedgePiece.base.x1 - wedgePiece.base.x0).toFixed(1)} x ${g.sd} mm)` : ''}. No piece is longer than 130 mm. Each row piece stands on its own ${kName} base and has no bare ${wName} or ${kName} unit: the pins are the references. Probe units are ${g.uw} mm wide and ${g.ud} mm deep, ${g.pitch} mm mean pitch (the units sit between pins of different widths). ${alt ? `Between the units and at both ends stand pins that alternate white (${wName}, ${g.pinwW} mm) and black (${kName}, opaque, ${g.pinwK} mm)` : `Between the units and at both ends stand a black (${kName}, ${g.pinwK} mm) and a white (${wName}, ${g.pinwW} mm) pin`}, with the unit's outer profile: a vertical wall, a 45 degree roof and a flat top, flush with the unit fronts. The white pins are wide (${g.pinwW} mm) because a white pin is translucent sideways, so a thin one would show the neighbouring colours (the black pin is opaque, ${g.pinwK} mm is enough); the sample windows keep 0.5 mm from each pin edge. Every unit therefore has a black and a white pin of the same height and orientation beside it. A unit has, side by side, a ${plan.skin} mm skin of its recipe over a ${kName} core and over a ${wName} core (z ${g.zK0} to ${g.zK1} mm; the ${kName} half is next to the black pin), and above them a tower: a 3-wall face (z ${g.zW1} to ${g.zRF} mm) over a cavity, a 45 degree roof (to z ${g.zTop} mm) and a flat top. There is no bare core column in the unit.`,
    '',
    plan.refTranslucent
      ? `Reference note: no opaque dark filament is in this set, so ${kName} is used as the K reference although it is translucent. The fit then models it as translucent; fits that depend on it are flagged.`
      : `References: K is ${kName} and W is ${wName}.`,
    '',
    '## Print',
    '',
    `- Print the 3mf as exported: one object of separate parts at 0.2 mm layers. The solid parts have 20 top and bottom shell layers and the ${nu} towers have 3 walls, 0% infill and 5 shell layers (object and part settings; do not change them).`,
    `- Leave \`enable_mixed_color_sublayer\` on (the exported project sets it) and the prime tower on, at its exported position.`,
    ...(hasSub
      ? [
          '- Some recipes have 5% components. Bambu Studio may rewrite them when the project is loaded or edited; check the mixed filament list afterwards.',
        ]
      : []),
    `- After slicing, check the first layers: the ${kName} bases, then the ${kName} and ${wName} cores and pins, with each unit's skin in its own filament and no merged infill between parts.`,
    '',
    '## Photos',
    '',
    `One front and one overhead photo per piece, in the same lighting (${rows.length * 2 + (wedgePiece ? 1 : 0)} photos: ${rows.map((p) => `F and T of piece ${p.id}`).join(', ')}${wedgePiece ? `, and T of piece ${wedgePiece.id}; a front photo of the wedge strip is not used` : ''}). Take Photo F straight on from the front with the camera 10 to 20 degrees above the piece, and Photo T from straight above, each with the piece filling the frame (a piece is at most 130 mm, so 0.8 to 1 m away at 2x zoom is enough). Lay each piece on white paper, with some paper visible around it (the paper shows through the thin wedge tiles). Live Photo and filters off, even light, no glare on the roofs.`,
    '',
    'If your phone can shoot RAW (DNG), use it for both photos and tell the app: the tone curve is then known and does not have to be fitted.',
    '',
    '## Units',
    '',
    '| # | Piece | Label | Recipe | Slot | x range (mm) |',
    '|---|---|---|---|---|---|',
    ...plan.units.map(
      (u) =>
        `| ${u.index + 1} | ${plan.pieces[u.piece].id} | ${u.label} | ${recipeText(u.recipe)} | ${u.slot} | ${u.x0.toFixed(1)} to ${(u.x0 + g.uw).toFixed(1)} |`,
    ),
    '',
    '## Wedge strip',
    '',
    `Piece ${wedgePiece?.id ?? ''}, groups left to right: ${plan.wedge.map((w) => slotName(w.slot)).join(', ')}. Each group has tiles of ${plan.wedge[0].tiles.map((t) => (t ? `${t} mm` : 'bare')).join(', ')} over a base that is ${kName} in front and ${wName} behind.`,
    '',
    `Plate: ${nu} units, ${plan.units.filter((u) => u.recipe.slots.length > 1).length} mixed slots.`,
    '',
  ];
  return lines.join('\n');
}
