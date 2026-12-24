import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';

type Native = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  ref?: Ref<HTMLInputElement>;
  /** words beside the box; without them give `aria-label` */
  children?: ReactNode;
};

function Box({
  type,
  children,
  className = '',
  title,
  ...rest
}: Native & { type: 'checkbox' | 'radio' }) {
  const box = <input type={type} className="ui-check-box" {...rest} />;
  return children === undefined ? (
    <span className={`ui-check ${className}`.trim()} title={title}>
      {box}
    </span>
  ) : (
    <label className={`ui-check ${className}`.trim()} title={title}>
      {box}
      <span>{children}</span>
    </label>
  );
}

export const Checkbox = (p: Native) => <Box type="checkbox" {...p} />;
export const Radio = (p: Native) => <Box type="radio" {...p} />;

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  /** tooltip */
  tip?: string;
  /** picture above the label */
  picture?: ReactNode;
}

/**
 * One choice of a few, all in view. `name` is the accessible name of the group; with pictures the options stand
 * as tiles.
 */
export function Segmented<T extends string>({
  name,
  value,
  options,
  onChange,
  className = '',
}: {
  name: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (v: T) => void;
  className?: string;
}) {
  const group = useId();
  const pictured = options.some((o) => o.picture);
  return (
    <div
      className={`ui-seg${pictured ? ' pictured' : ''} ${className}`.trim()}
      role="radiogroup"
      aria-label={name}
    >
      {options.map((o) => (
        <label key={o.value} title={o.tip}>
          <input
            type="radio"
            name={group}
            value={o.value}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          <span>
            {o.picture}
            {o.label}
          </span>
        </label>
      ))}
    </div>
  );
}
