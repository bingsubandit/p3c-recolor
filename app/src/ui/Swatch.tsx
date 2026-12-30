import { checkerStyle } from './checker';
import { Icon } from '../components/Icon';

/** A patch of a data colour (a filament, a model colour, a predicted print). */
export function Swatch({
  color,
  size = 'md',
  round,
  label,
  dark,
}: {
  color: string;
  /** a see-through colour: `color` is it over white, this over the checker's dark tone */
  dark?: string;
  size?: 'sm' | 'md' | 'lg';
  round?: boolean;
  /** accessible name; without it the patch is decoration */
  label?: string;
}) {
  return (
    <span
      className={`ui-swatch ${size}${round ? ' round' : ''}${dark ? ' ui-checker' : ''}`}
      style={dark ? checkerStyle(color, dark) : { background: color }}
      {...(label || dark
        ? {
            role: 'img',
            'aria-label': [label, dark && 'transparent']
              .filter(Boolean)
              .join(', '),
          }
        : { 'aria-hidden': true })}
    />
  );
}

const transparent = (percent?: number) =>
  percent === undefined ? '' : `, ${percent} percent transparent`;

/** Model colour left, predicted print right: always in this order. */
export function SplitSwatch({
  model,
  print,
  size = 'md',
  locked,
  printNote,
  printDark,
  modelDark,
  modelPercent,
  printPercent,
}: {
  model: string;
  print: string;
  /** a see-through print: `print` is it over white, this over the checker's dark tone */
  printDark?: string;
  /** a see-through wish: `model` is it over white, this over the checker's dark tone */
  modelDark?: string;
  /** wanted and reached transparency, both given for a see-through wish (said, not shown) */
  modelPercent?: number;
  printPercent?: number;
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
        className={modelDark ? 'ui-checker' : undefined}
        style={
          modelDark ? checkerStyle(model, modelDark) : { background: model }
        }
        role="img"
        aria-label={`Colour to match ${model.toUpperCase()}${transparent(modelPercent)}`}
      />
      <span
        className={printDark ? 'ui-checker' : undefined}
        style={
          printDark ? checkerStyle(print, printDark) : { background: print }
        }
        role="img"
        aria-label={`Will print ${print.toUpperCase()}${transparent(printPercent) || (printDark ? ', transparent' : '')}`}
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
