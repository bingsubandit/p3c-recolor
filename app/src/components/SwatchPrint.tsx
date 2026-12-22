import { useMemo } from 'react';
import { saveFile } from '../lib/download';
import { recordPrintedSwatch } from '../lib/calibration/cardPlanStore';
import {
  buildSwatchPrint,
  planSwatch,
  swatchLegendMarkdown,
  type SwatchColor,
  type SwatchPlan,
} from '../lib/calibration/swatch';

/** Build the swatch plan for the palette rows (null when there is nothing to print). */
export const useSwatchPlan = (
  colors: SwatchColor[],
  epoch: unknown,
  filaments: unknown,
): SwatchPlan | null =>
  // the table epoch changes the predicted hex values; the set says which filament is in each slot
  useMemo(
    () => (colors.length ? planSwatch(colors) : null),
    [colors, epoch, filaments],
  );

/**
 * Download the model's swatch plate (3MF and legend). Returns the message to show: where the files went, that
 * the download was cancelled, or why it failed.
 */
export async function saveSwatch(
  swatch: SwatchPlan,
  name: string,
): Promise<string> {
  try {
    const { bytes } = await buildSwatchPrint(swatch);
    const a = await saveFile(`${name}_swatch.3mf`, bytes, 'model/3mf');
    recordPrintedSwatch(swatch);
    const b = await saveFile(
      `${name}_swatch_legend.md`,
      swatchLegendMarkdown(swatch),
      'text/markdown',
    );
    return a.note ?? b.note ?? `Saved ${a.filename} and ${b.filename}.`;
  } catch (e) {
    const er = e as { message?: string; code?: string };
    return er.code === 'declined'
      ? 'Download cancelled.'
      : `Swatch failed: ${er.message ?? String(e)}`;
  }
}

/** What the swatch is and how to use it: the tooltip of its menu items. */
export const swatchHint = (swatch: SwatchPlan | null): string =>
  swatch
    ? `A small upright card (like the calibration card) with the ${swatch.entries.length} mixes chosen for this model, one cell each between black and white reference strips, and a legend of each cell's palette colour and predicted hex. Print it, then photograph it to refine the predictions, or compare it by eye and use "After printing" in a colour row.${swatch.dropped.length ? ` The plate holds ${swatch.capacity} mixes; ${swatch.dropped.length} smaller colour(s) are left off.` : ''}`
    : 'No mixes to print yet.';
