import { checkerStyle } from './checker';
/** A bar cut into the shares of the parts, each in its own data colour. */
export function ShareBar({
  parts,
  label,
}: {
  /** `dark`: a see-through colour, drawn as a checker (`color` over white, `dark` over the dark tone) */
  parts: {
    key: string | number;
    color: string;
    dark?: string;
    share: number;
  }[];
  label: string;
}) {
  return (
    <div className="ui-sharebar" role="img" aria-label={label}>
      {parts.map((p) => (
        <span
          key={p.key}
          className={p.dark ? 'ui-checker' : undefined}
          style={
            p.dark
              ? { flexGrow: p.share, ...checkerStyle(p.color, p.dark) }
              : { flexGrow: p.share, background: p.color }
          }
        />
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

/** One value on a continuous scale from zero, with a mark on the scale; rows of the same `max` compare by length. */
export function ScaleBar({
  label,
  value,
  max,
  mark,
  tone,
  text,
}: {
  label: string;
  value: number;
  max: number;
  mark: number;
  tone: 'good' | 'mid' | 'bad';
  /** the value in words and digits, beside the label */
  text: string;
}) {
  const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <div className="ui-scale">
      <span>{label}</span>
      <b>{text}</b>
      <div
        className={`ui-scale-track ${tone}`}
        role="img"
        aria-label={`${label}: ${text}`}
      >
        <i style={{ width: at(value) }} />
        <u style={{ left: at(mark) }} />
      </div>
    </div>
  );
}
