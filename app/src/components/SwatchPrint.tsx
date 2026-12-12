import { useMemo, useState } from 'react';
import { saveFile } from '../lib/download';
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
): SwatchPlan | null =>
  // the table epoch changes the predicted hex values and which filaments exist
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemo(() => (colors.length ? planSwatch(colors) : null), [colors, epoch]);

/** Download button for the model's swatch plate (3mf and legend) and a way into the photo/fit dialog. */
export function SwatchPrint({
  swatch,
  name,
  onPhotograph,
}: {
  swatch: SwatchPlan | null;
  name: string;
  onPhotograph: () => void;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const download = async () => {
    if (!swatch) return;
    setBusy(true);
    setMsg(null);
    try {
      const { bytes } = await buildSwatchPrint(swatch);
      const a = await saveFile(`${name}_swatch.3mf`, bytes, 'model/3mf');
      const b = await saveFile(
        `${name}_swatch_legend.md`,
        swatchLegendMarkdown(swatch),
        'text/markdown',
      );
      setMsg(a.note ?? b.note ?? `Saved ${a.filename} and ${b.filename}.`);
    } catch (e) {
      const er = e as { message?: string; code?: string };
      setMsg(
        er.code === 'declined'
          ? 'Download cancelled.'
          : `Swatch failed: ${er.message ?? String(e)}`,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel">
      <div className="actions wrap">
        <button
          className="ghost"
          disabled={!swatch || busy}
          onClick={() => void download()}
        >
          Print a swatch of this model's colors
        </button>
        <button
          className="ghost"
          disabled={!swatch}
          onClick={onPhotograph}
        >
          Photograph a printed swatch…
        </button>
      </div>
      <p className="note">
        {swatch
          ? `A small upright card (like the calibration card) with the ${swatch.entries.length} mixes chosen for this model, one cell each between black and white reference strips, and a legend of each cell's palette color and predicted hex. Print it, then photograph it to refine the predictions, or compare it by eye and use "Adjust to print" in a color row.${swatch.dropped.length ? ` The plate holds ${swatch.capacity} mixes; ${swatch.dropped.length} smaller color(s) are left off.` : ''}`
          : 'No mixes to print yet.'}
      </p>
      {msg && <p className="note">{msg}</p>}
    </div>
  );
}
