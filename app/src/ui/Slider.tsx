import type { CSSProperties, InputHTMLAttributes } from 'react';

/** A range input. Filled in the accent; a filament's slider is filled in the filament's own colour. */
export function Slider({
  value,
  min = 0,
  max = 100,
  fill,
  className = '',
  style,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & {
  value: number;
  min?: number;
  max?: number;
  /** colour of the filament the slider sets */
  fill?: string;
}) {
  const at = max > min ? (value - min) / (max - min) : 0;
  return (
    <input
      type="range"
      className={`ui-range ${fill ? 'filament ' : ''}${className}`.trim()}
      min={min}
      max={max}
      value={value}
      style={
        {
          ...style,
          '--at': at,
          ...(fill && { '--fill': fill }),
        } as CSSProperties
      }
      {...rest}
    />
  );
}
