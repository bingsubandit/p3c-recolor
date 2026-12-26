import { useMemo } from 'react';
import { saveFile } from '../lib/download';
import { recordPrintedSwatch } from '../lib/calibration/cardPlanStore';
import {
  buildSwatchPrint,
  planSwatch,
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
 * Download the model's swatch plate (3MF, which carries its plan). Returns the message to show: where the file
 * went, that the download was cancelled, or why it failed.
 */
export async function saveSwatch(
  swatch: SwatchPlan,
  name: string,
): Promise<string> {
  try {
    const { bytes } = await buildSwatchPrint(swatch);
    const r = await saveFile(`${name}_swatch.3mf`, bytes, 'model/3mf');
    recordPrintedSwatch(swatch);
    return r.note ?? `Saved ${r.filename}.`;
  } catch (e) {
    const er = e as { message?: string; code?: string };
    return er.code === 'declined'
      ? 'Download cancelled.'
      : `Swatch failed: ${er.message ?? String(e)}`;
  }
}

/** The tooltip of the swatch's menu items. */
export const swatchHint = (swatch: SwatchPlan | null): string =>
  swatch
    ? `A small upright card with one patch for each of ${swatch.entries.length} mixes${swatch.dropped.length ? `; ${swatch.dropped.length} smaller colour(s) do not fit` : ''}`
    : 'No mixes to print yet.';
