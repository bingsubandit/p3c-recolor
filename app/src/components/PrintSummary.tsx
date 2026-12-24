import type { PrintEstimate } from '../lib/printEstimate';
import {
  gramsRangeText,
  gramsText,
  shareText,
  timeRangeText,
  type FilamentRow,
} from '../lib/printSummary';
import { IconButton, ShareBar, Sparkline, Stat, Swatch } from '../ui';

const BUCKETS = 60;

/** Bars of the per-layer values, at most BUCKETS of them (each the largest of its layers). */
export function sparkBars(
  perLayer: ArrayLike<number>,
  buckets = BUCKETS,
): number[] {
  const n = perLayer.length;
  if (!n) return [];
  const k = Math.min(buckets, n);
  const out: number[] = [];
  for (let b = 0; b < k; b++) {
    const lo = Math.floor((b * n) / k);
    const hi = Math.max(lo + 1, Math.floor(((b + 1) * n) / k));
    let m = 0;
    for (let i = lo; i < hi; i++) m = Math.max(m, perLayer[i]);
    out.push(m);
  }
  return out;
}

/**
 * What the print needs, opened from the facts line. Time, weight, layers and filament changes are estimates
 * of Bambu Studio's figures from the export itself (lib/printEstimate.ts); time and weight are ranges because the
 * estimate differs from Studio's slice by up to about a fifth.
 */
export function PrintSummary({
  estimate,
  rows,
  layerHeight,
  walls,
  onClose,
}: {
  estimate: PrintEstimate | null;
  rows: FilamentRow[];
  layerHeight?: number;
  walls?: number;
  /** closes the panel */
  onClose?: () => void;
}) {
  const sw = estimate?.switches ?? null;
  const bars = sw ? sparkBars(sw.perLayer) : [];
  return (
    <div className="summary" data-testid="print-summary">
      <header className="sumhead">
        <h2>Print summary</h2>
        <span className="note">≈ estimates</span>
        {onClose && (
          <IconButton icon="x" label="Close summary" onClick={onClose} />
        )}
      </header>
      <div className="sumstats" data-testid="estimate-slot">
        <Stat
          testId="estimate-time"
          icon="clock"
          label="Print time"
          value={estimate ? timeRangeText(estimate.seconds) : '–'}
        />
        <Stat
          testId="estimate-grams"
          icon="weight"
          label="Filament"
          value={estimate ? gramsRangeText(estimate.grams) : '–'}
          note={
            rows.length
              ? `${rows.length} ${rows.length === 1 ? 'spool' : 'spools'}`
              : ''
          }
        />
        <Stat
          testId="estimate-layers"
          icon="layers"
          label="Layers"
          value={estimate ? estimate.layers.toLocaleString('en') : '–'}
          note={`${layerHeight ? `${layerHeight.toFixed(2)} mm` : ''}${walls !== undefined ? ` · ${walls} walls` : ''}`}
        />
        <Stat
          testId="switch-tile"
          icon="repeat"
          label="Switches"
          value={sw ? sw.total.toLocaleString('en') : '–'}
          note={
            sw && sw.perLayer.length ? `${sw.mean.toFixed(1)} per layer` : ''
          }
        />
      </div>
      <h3 className="caps">Filament use</h3>
      {rows.length === 0 ? (
        <p className="note">No colours to print yet.</p>
      ) : (
        <>
          <ShareBar
            parts={rows.map((r) => ({
              key: r.head,
              color: r.hex,
              share: r.share,
            }))}
            label={rows
              .map((r) => `${r.name} ${Math.round(r.share * 100)} percent`)
              .join(', ')}
          />
          <ul className="uselist">
            {rows.map((r) => (
              <li key={r.head}>
                <Swatch color={r.hex} size="sm" round />
                <span className="uname">{r.name}</span>
                <span className="ugrams">{gramsText(r.grams)}</span>
                <span className="uval">{shareText(r.share)}</span>
              </li>
            ))}
          </ul>
          <p className="note">
            Weights include flushing. Bambu Studio shows its own figures.
          </p>
        </>
      )}
      {bars.length > 0 && sw && (
        <>
          <h3 className="caps">Switches per layer</h3>
          <Sparkline
            values={bars}
            label={`Switches per layer: up to ${sw.max}, ${sw.perLayer.length} layers${layerHeight ? ` of ${layerHeight.toFixed(2)} mm` : ''}`}
          />
          <div className="sparkcap">
            <span>Layer 1</span>
            <span>0 to {sw.max} per layer</span>
            <span>Layer {sw.perLayer.length}</span>
          </div>
        </>
      )}
    </div>
  );
}
