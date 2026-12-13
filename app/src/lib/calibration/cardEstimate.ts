// Time and filament weight of printing the calibration card, from the same estimate the print summary uses
// (lib/printEstimate.ts): the card's own mesh and mixes, sliced with the active printer's process settings and the
// test-print overrides (no flush into infill).
import type { LoadedModel, Recipe } from '../types';
import type { CardPlan } from './card';
import { estimatePrint, processOf, type PrintEstimate } from '../printEstimate';
import { colourSlots, templateOf, type PrinterProfile } from '../printers';
import { TEST_PRINT_PROJECT_OVERRIDES } from '../threemf/export';

/** `model` is the card's mesh (card.ts `buildCardPrint`); its cells are source extruders 1..n, its foot n + 1. */
export function estimateCard(
  model: LoadedModel,
  plan: CardPlan,
  printer: PrinterProfile,
): PrintEstimate {
  const recipes: Record<number, Recipe> = {};
  plan.nubs.forEach((n, i) => (recipes[i + 1] = n.recipe));
  recipes[plan.nubs.length + 1] = { slots: [plan.baseSlot], ratios: [1] };
  const heads = colourSlots(printer);
  return estimatePrint({
    positions: model.positions,
    states: model.states,
    fallback: model.usedExtruders[0] ?? 1,
    recipes,
    physical: (s) => heads[s - 1] ?? s,
    process: processOf(
      templateOf(printer).settings as Record<string, unknown>,
      TEST_PRINT_PROJECT_OVERRIDES,
    ),
  });
}
