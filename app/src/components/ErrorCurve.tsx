// Small curve of the colour error against the palette size (number of free mixed colours), with the current
// size marked. `curve[k]` is the mean ΔE00 of the targets (after the gamut map) to their closest print with k
// mixed colours opened; the curve comes from the nested greedy choice of the one-step solve.
export function ErrorCurve({
  curve,
  size,
  max,
}: {
  curve: number[];
  /** current palette size (null = no limit) */
  size: number | null;
  max: number;
}) {
  if (curve.length < 2) return null;
  const W = 220,
    H = 56,
    P = 6;
  const last = curve.length - 1;
  const hi = Math.max(...curve, 1e-9);
  const x = (k: number) => P + (k / last) * (W - 2 * P);
  const y = (v: number) => P + (1 - v / hi) * (H - 2 * P);
  const k = Math.min(size === null ? last : size, last);
  const pts = curve.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const label = `Colour error against palette size: ${curve[0].toFixed(1)} with no mixed colour, ${curve[k].toFixed(1)} at ${k}, ${curve[last].toFixed(1)} at ${last}. Limit ${max}.`;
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
          cy={y(curve[k])}
          r="3.5"
          fill="var(--accent)"
          data-testid="error-curve-now"
        />
      </svg>
      <figcaption>
        Colour error (ΔE00): <b>{curve[k].toFixed(1)}</b> with {k}, down from{' '}
        {curve[0].toFixed(1)} with none.
      </figcaption>
    </figure>
  );
}
