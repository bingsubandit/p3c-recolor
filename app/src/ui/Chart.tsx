/** A bar cut into the shares of the parts, each in its own data colour. */
export function ShareBar({
  parts,
  label,
}: {
  parts: { key: string | number; color: string; share: number }[];
  label: string;
}) {
  return (
    <div className="ui-sharebar" role="img" aria-label={label}>
      {parts.map((p) => (
        <span key={p.key} style={{ flexGrow: p.share, background: p.color }} />
      ))}
    </div>
  );
}

/** Small bars of a series, scaled to its largest value. */
export function Sparkline({
  values,
  label,
}: {
  values: readonly number[];
  label: string;
}) {
  const top = Math.max(1, ...values);
  return (
    <div className="ui-spark" role="img" aria-label={label}>
      {values.map((v, i) => (
        <i key={i} style={{ height: `${Math.max(6, (v / top) * 100)}%` }} />
      ))}
    </div>
  );
}
