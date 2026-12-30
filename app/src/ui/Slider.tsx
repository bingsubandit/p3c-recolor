import type { CSSProperties, InputHTMLAttributes } from 'react';

/** A range input. Filled in the accent; a filament's slider is filled in the filament's own colour. */
export function Slider({
  value,
  min = 0,
  max = 100,
  fill,
  mark,
  className = '',
  style,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & {
  value: number;
  min?: number;
  max?: number;
  /** colour of the filament the slider sets */
  fill?: string;
  /** a second value shown as a line on the track */
  mark?: number;
}) {
  const at = max > min ? (value - min) / (max - min) : 0;
  return (
    <input
      type="range"
      className={`ui-range ${fill ? 'filament ' : ''}${mark === undefined ? '' : 'marked '}${className}`.trim()}
      min={min}
      max={max}
      value={value}
      style={
        {
          ...style,
          '--at': at,
          ...(mark !== undefined && {
            '--mark': max > min ? (mark - min) / (max - min) : 0,
          }),
          ...(fill && { '--fill': fill }),
        } as CSSProperties
      }
      {...rest}
    />
  );
}
