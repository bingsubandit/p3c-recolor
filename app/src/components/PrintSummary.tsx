import type { PrintEstimate } from '../lib/printEstimate';
import {
  gramsRangeText,
  gramsText,
  shareText,
  timeRangeText,
  type FilamentRow,
} from '../lib/printSummary';
import { Icon } from './Icon';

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
 * Inspector with nothing selected: what the print needs. Time, weight, layers and filament changes are estimates
 * of Bambu Studio's figures from the export itself (lib/printEstimate.ts); time and weight are ranges because the
 * estimate differs from Studio's slice by up to about a fifth.
 */
export function PrintSummary({
  estimate,
  rows,
  layerHeight,
  onClose,
}: {
  estimate: PrintEstimate | null;
  rows: FilamentRow[];
  layerHeight?: number;
  /** closes the drawer under 1024 px (the button is hidden on wider screens) */
  onClose?: () => void;
}) {
  const sw = estimate?.switches ?? null;
  const bars = sw ? sparkBars(sw.perLayer) : [];
  const top = Math.max(1, ...bars);
  return (
    <div className="summary" data-testid="print-summary">
      <header className="sumhead">
        <h2>Print summary</h2>
        <span className="note">≈ estimates</span>
        {onClose && (
          <button
            type="button"
            className="ui-btn ui-ibtn ghost narrow-only"
            aria-label="Close summary"
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        )}
      </header>
      <div className="tiles" data-testid="estimate-slot">
        <div className="tile" data-testid="estimate-time">
          <span className="tl">
            <Icon name="clock" size={14} />
            Print time
          </span>
          <span className="tv">
            {estimate ? timeRangeText(estimate.seconds) : '–'}
          </span>
          <span className="ts">Studio will show its own</span>
        </div>
        <div className="tile" data-testid="estimate-grams">
          <span className="tl">
            <Icon name="weight" size={14} />
            Filament
          </span>
          <span className="tv">
            {estimate ? gramsRangeText(estimate.grams) : '–'}
          </span>
          <span className="ts">
            {rows.length
              ? `${rows.length} ${rows.length === 1 ? 'spool' : 'spools'}`
              : ''}
          </span>
        </div>
        <div className="tile" data-testid="estimate-layers">
          <span className="tl">
            <Icon name="layers" size={14} />
            Layers
          </span>
          <span className="tv">
            {estimate ? estimate.layers.toLocaleString('en') : '–'}
          </span>
          <span className="ts">
            {estimate && layerHeight ? `${layerHeight.toFixed(2)} mm each` : ''}
          </span>
        </div>
        <div className="tile" data-testid="switch-tile">
          <span className="tl">
            <Icon name="repeat" size={14} />
            Switches
          </span>
          <span className="tv">{sw ? sw.total.toLocaleString('en') : '–'}</span>
          <span className="ts">
            {sw && sw.perLayer.length ? `${sw.mean.toFixed(1)} per layer` : ''}
          </span>
        </div>
      </div>
      <h3 className="caps">Filament use</h3>
      {rows.length === 0 ? (
        <p className="note">No colours to print yet.</p>
      ) : (
        <>
          <div
            className="usebar"
            role="img"
            aria-label={rows
              .map((r) => `${r.name} ${Math.round(r.share * 100)} percent`)
              .join(', ')}
          >
            {rows.map((r) => (
              <span
                key={r.head}
                style={{ flexGrow: r.share, background: r.hex }}
              />
            ))}
          </div>
          <ul className="uselist">
            {rows.map((r) => (
              <li key={r.head}>
                <span
                  className="dot"
                  style={{ background: r.hex }}
                  aria-hidden="true"
                />
                <span className="uname">{r.name}</span>
                <span className="ugrams">{gramsText(r.grams)}</span>
                <span className="uval">{shareText(r.share)}</span>
              </li>
            ))}
          </ul>
          <p className="note">
            Weights include what each change flushes. Studio will show its own
            figures.
          </p>
        </>
      )}
      {bars.length > 0 && sw && (
        <>
          <h3 className="caps">Switches per layer</h3>
          <div
            className="spark"
            role="img"
            aria-label={`Switches per layer: up to ${sw.max}, ${sw.perLayer.length} layers${layerHeight ? ` of ${layerHeight.toFixed(2)} mm` : ''}`}
          >
            {bars.map((v, i) => (
              <i
                key={i}
                style={{ height: `${Math.max(6, (v / top) * 100)}%` }}
              />
            ))}
          </div>
          <div className="sparkcap">
            <span>Layer 1</span>
            <span>0 to {sw.max} per layer</span>
            <span>Layer {sw.perLayer.length}</span>
          </div>
        </>
      )}
      <p className="sumhint">
        <Icon name="sparkles" size={14} />
        Click a colour in the list or on the model to edit it.
      </p>
    </div>
  );
}
