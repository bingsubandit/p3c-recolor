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
  const lines = [
    `# ${name} calibration plate v3`,
    '',
    `Filaments: ${plan.available.map((s) => slotName(s)).join(', ')}. One row of ${nu} probe units (each ${g.uw} mm wide, ${g.ud} mm deep, ${g.pitch} mm pitch) separated by ${g.pinw} mm white pins, on a ${kName} base, and a wedge strip behind it. Each unit has a ${kName} core (z ${g.zK0} to ${g.zK1} mm) under a ${wName} core (z ${g.zK1} to ${g.zW1} mm) behind a ${plan.skin} mm skin of the unit's recipe, with the left half of the core bare as the local K and W reference, and a tower on top: a vertical wall (z ${g.zW1} to ${g.zRF} mm), a 45 degree roof (to z ${g.zTop} mm) and a flat top.`,
    '',
    plan.refTranslucent
      ? `Reference note: no opaque dark filament is in this set, so ${kName} is used as the K reference although it is translucent. The fit then models it as translucent; fits that depend on it are flagged.`
      : `References: K is ${kName} and W is ${wName}.`,
    '',
    '## Print',
    '',
    `- Print the 3mf as exported: one object of separate parts at 0.2 mm layers. The solid parts have 20 top and bottom shell layers and the 20 towers have 3 walls, 0% infill and 5 shell layers (object and part settings; do not change them).`,
    `- Leave \`enable_mixed_color_sublayer\` on (the exported project sets it) and the prime tower on, at its exported position.`,
    ...(hasSub
      ? [
          '- Some recipes have 5% components. Bambu Studio may rewrite them when the project is loaded or edited; check the mixed filament list afterwards.',
        ]
      : []),
    `- After slicing, check the first layers: the ${kName} base, then ${kName} and ${wName} cores, with each unit's skin in its own filament and no merged infill between parts.`,
    '',
    '## Photos',
    '',
    `Two photos of the whole plate, in the same lighting: Photo F (front) straight on from the front with the camera 10 to 20 degrees above the plate, and Photo T (top) from straight above. Lay the plate on white paper for Photo T (the paper shows through the thin wedge tiles). Live Photo and filters off, even light, no glare on the roofs.`,
    '',
    'If your phone can shoot RAW (DNG), use it for both photos and tell the app: the tone curve is then known and does not have to be fitted.',
    '',
    '## Units',
    '',
    '| # | Label | Recipe | Slot | x range (mm) |',
    '|---|---|---|---|---|',
    ...plan.units.map(
      (u) =>
        `| ${u.index + 1} | ${u.label} | ${recipeText(u.recipe)} | ${u.slot} | ${u.x0.toFixed(1)} to ${(u.x0 + g.uw).toFixed(1)} |`,
    ),
    '',
    '## Wedge strip',
    '',
    `Groups left to right: ${plan.wedge.map((w) => slotName(w.slot)).join(', ')}. Each group has tiles of ${plan.wedge[0].tiles.map((t) => (t ? `${t} mm` : 'bare')).join(', ')} over a base that is ${kName} in front and ${wName} behind.`,
    '',
    `Plate: ${nu} units, ${plan.units.filter((u) => u.recipe.slots.length > 1).length} mixed slots.`,
    '',
  ];
  return lines.join('\n');
}
