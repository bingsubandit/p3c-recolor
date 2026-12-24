import { Icon } from '../components/Icon';

/** A patch of a data colour (a filament, a model colour, a predicted print). */
export function Swatch({
  color,
  size = 'md',
  round,
  label,
}: {
  color: string;
  size?: 'sm' | 'md' | 'lg';
  round?: boolean;
  /** accessible name; without it the patch is decoration */
  label?: string;
}) {
  return (
    <span
      className={`ui-swatch ${size}${round ? ' round' : ''}`}
      style={{ background: color }}
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    />
  );
}

/** Model colour left, predicted print right: always in this order. */
export function SplitSwatch({
  model,
  print,
  size = 'md',
  locked,
  printNote,
}: {
  model: string;
  print: string;
  size?: 'md' | 'lg';
  /** the mix is kept: a lock on the corner */
  locked?: boolean;
  /** more about the print side, as its tooltip */
  printNote?: string;
}) {
  return (
    <span
      className={`ui-split ${size}`}
      role="group"
      aria-label="Colour to match and what will print"
    >
      <span
        style={{ background: model }}
        role="img"
        aria-label={`Colour to match ${model.toUpperCase()}`}
      />
      <span
        style={{ background: print }}
        role="img"
        aria-label={`Will print ${print.toUpperCase()}`}
        title={printNote}
      />
      <Icon name="arrow-right" size={14} className="ui-split-arrow" />
      {locked && (
        <span className="ui-split-lock" aria-hidden="true">
          <Icon name="lock" size={14} />
        </span>
      )}
    </span>
  );
}
