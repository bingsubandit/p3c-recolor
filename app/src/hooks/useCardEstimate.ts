import { useEffect, useState } from 'react';
import { estimateCard } from '../lib/calibration/cardEstimate';
import { buildCardPrint, planCard } from '../lib/calibration/card';
import type { PrintEstimate } from '../lib/printEstimate';
import * as Sets from '../lib/sets';

/** Let the page paint before the card is built for its estimate. */
const BUILD_AFTER_PAINT_MS = 250;

/** Print time and filament of the calibration card for the active printer and filaments; null until known. */
export function useCardEstimate(wanted: boolean): PrintEstimate | null {
  const [estimate, setEstimate] = useState<PrintEstimate | null>(null);
  const version = Sets.getSetupVersion();
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    const h = setTimeout(() => {
      const plan = planCard();
      buildCardPrint(plan)
        .then(
          (p) =>
            live &&
            setEstimate(estimateCard(p.model, plan, Sets.activePrinter())),
        )
        .catch(() => live && setEstimate(null));
    }, BUILD_AFTER_PAINT_MS);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [version, wanted]);
  return estimate;
}
