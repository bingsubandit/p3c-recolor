// Small curve of the colour error against the palette size (number of free mixed colours), with the current
// size marked. `curve[k]` is the area-weighted ΔE00 of the print to the ORIGINAL colours (the number the rows
// and the total in the settings use) when the solve may open k mixed colours. `now` is the total shown for the
// current palette, so the marked point and the sentence always agree with it.
import { useMemo } from 'react';

export function ErrorCurve({
  compute,
  size,
  max,
  now,
}: {
  /** solves the palette once per size: called only while the curve is shown */
  compute: () => number[];
  /** the total ΔE00 shown with the palette now (defaults to the curve at the current size) */
  now?: number;
  /** current palette size (null = no limit) */
  size: number | null;
  max: number;
}) {
  const curve = useMemo(compute, [compute]);
  if (curve.length < 2) return null;
  const W = 220,
    H = 56,
    P = 6;
  const last = curve.length - 1;
  const hi = Math.max(...curve, 1e-9);
  const x = (k: number) => P + (k / last) * (W - 2 * P);
  const y = (v: number) => P + (1 - Math.min(v, hi) / hi) * (H - 2 * P);
  const k = Math.min(size === null ? last : size, last);
  const cur = now ?? curve[k];
  const pts = curve.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const label = `Colour error against your colours (ΔE00) by palette size: ${curve[0].toFixed(1)} with no mixed colour, ${cur.toFixed(1)} now with ${k}, ${curve[last].toFixed(1)} with ${last}. Limit ${max}.`;
  return (
    <figure className="errcurve" data-testid="error-curve">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={label}
      >
        <polyline
          points={pts.join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          opacity="0.7"
        />
        <circle
          cx={x(k)}
          cy={y(cur)}
          r="3.5"
          fill="var(--accent)"
          data-testid="error-curve-now"
        />
      </svg>
      <figcaption>
        Error against your colours (ΔE00): <b>{cur.toFixed(1)}</b> with {k}{' '}
        mixed colour{k === 1 ? '' : 's'}, against {curve[0].toFixed(1)} with
        none.
      </figcaption>
    </figure>
  );
}
