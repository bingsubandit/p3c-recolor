import type { FilamentShare, LayerSwitches } from '../lib/printSummary';
import { Icon } from './Icon';
import type { MixFilament } from './PalettePanel';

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

const pct = (v: number) =>
  v >= 0.1 ? `${Math.round(v * 100)}%` : v > 0 ? '<10%' : '0%';

/**
 * Inspector with nothing selected: what the print needs. Today: how the filaments share the surface and how
 * many filament changes a layer needs (estimates from the palette and the mesh). Time, weight and layer
 * count have a reserved slot; they arrive with the print estimates and are not faked here.
 */
export function PrintSummary({
  shares,
  filaments,
  switches,
  layerHeight,
}: {
  shares: FilamentShare[];
  filaments: MixFilament[];
  switches: LayerSwitches | null;
  layerHeight?: number;
}) {
  const bars = switches ? sparkBars(switches.perLayer) : [];
  const top = Math.max(1, ...bars);
  return (
    <div className="summary" data-testid="print-summary">
      <header className="sumhead">
        <h2>Print summary</h2>
        <span className="note">≈ estimates</span>
      </header>
      <div className="tiles">
        <div className="tile pending" data-testid="estimate-slot">
          <span className="tl">
            <Icon name="clock" size={14} />
            Time, filament weight and layers
          </span>
          <span className="tv">Not yet</span>
          <span className="ts">They appear here with the print estimates.</span>
        </div>
        <div className="tile" data-testid="switch-tile">
          <span className="tl">
            <Icon name="repeat" size={14} />
            Switches
          </span>
          <span className="tv">
            {switches ? switches.total.toLocaleString('en') : '–'}
          </span>
          <span className="ts">
            {switches && switches.perLayer.length
              ? `${switches.mean.toFixed(1)} per layer`
              : ''}
          </span>
        </div>
      </div>
      <h3 className="caps">Filament use</h3>
      {shares.length === 0 ? (
        <p className="note">No colours to print yet.</p>
      ) : (
        <>
          <div
            className="usebar"
            role="img"
            aria-label={shares
              .map(
                (s) =>
                  `${filaments.find((f) => f.slot === s.slot)?.name ?? `Filament ${s.slot}`} ${Math.round(s.share * 100)} percent`,
              )
              .join(', ')}
          >
            {shares.map((s) => (
              <span
                key={s.slot}
                style={{
                  flexGrow: s.share,
                  background:
                    filaments.find((f) => f.slot === s.slot)?.hex ?? '#888888',
                }}
              />
            ))}
          </div>
          <ul className="uselist">
            {shares.map((s) => {
              const f = filaments.find((x) => x.slot === s.slot);
              return (
                <li key={s.slot}>
                  <span
                    className="dot"
                    style={{ background: f?.hex ?? '#888888' }}
                    aria-hidden="true"
                  />
                  <span className="uname">
                    {f?.name ?? `Filament ${s.slot}`}
                  </span>
                  <span className="uval">{pct(s.share)}</span>
                </li>
              );
            })}
          </ul>
          <p className="note">
            Share of the coloured surface; grams come with the estimates.
          </p>
        </>
      )}
      {bars.length > 0 && (
        <>
          <h3 className="caps">Switches per layer</h3>
          <div
            className="spark"
            role="img"
            aria-label={`Switches per layer: up to ${switches!.max}, ${switches!.perLayer.length} layers${layerHeight ? ` of ${layerHeight.toFixed(2)} mm` : ''}`}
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
            <span>0 to {switches!.max} per layer</span>
            <span>Layer {switches!.perLayer.length}</span>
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
