import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Icon, type IconName } from '../components/Icon';

export type ButtonVariant =
  'main' | 'plain' | 'quiet' | 'danger' | 'pill' | 'float';
export type ButtonSize = 'sm' | 'md' | 'lg';

type Native = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
  /** tooltip text */
  tip?: string;
  tipPos?: 'up' | 'start' | 'end';
};

const VARIANT: Record<ButtonVariant, string> = {
  main: 'primary',
  plain: '',
  quiet: 'ghost',
  danger: 'danger',
  pill: 'pill',
  float: 'float',
};

const classes = (...c: (string | false | undefined)[]) =>
  c.filter(Boolean).join(' ');

/**
 * A button with words. `main` is the one thing the user came to do (one per layer), `plain` any other action,
 * `quiet` one inside a bar or list, `danger` one that removes something, `pill` a tall rounded one with rich
 * content (what is loaded), `float` one lying over the stage. `block` fills the width; `row` is a
 * full-width, left-aligned pressable row with any content (a list entry or card).
 */
export function Button({
  variant = 'plain',
  size = 'md',
  icon,
  block,
  row,
  selected,
  tip,
  tipPos,
  className,
  children,
  type = 'button',
  ...rest
}: Native & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  block?: boolean;
  row?: boolean;
  selected?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type={type}
      className={classes(
        'ui-btn',
        VARIANT[variant],
        size !== 'md' && size,
        block && 'block',
        row && 'wide',
        selected && 'selected',
        className,
      )}
      data-tip={tip}
      data-tip-pos={tipPos}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 20} />}
      {children}
    </button>
  );
}

/** A button that is only an icon; `label` is its name for screen readers and, unless `tip` says more, its tooltip. */
export function IconButton({
  icon,
  label,
  tip,
  tipPos,
  size = 'md',
  variant = 'quiet',
  pressed,
  className,
  children,
  type = 'button',
  ...rest
}: Omit<Native, 'aria-label'> & {
  icon: IconName;
  label: string;
  size?: ButtonSize;
  variant?: ButtonVariant;
  /** a toggle's state */
  pressed?: boolean;
  /** a badge or other decoration */
  children?: ReactNode;
}) {
  return (
    <button
      type={type}
      className={classes(
        'ui-btn ui-ibtn',
        VARIANT[variant],
        size !== 'md' && size,
        className,
      )}
      aria-label={label}
      aria-pressed={pressed}
      data-tip={tip ?? label}
      data-tip-pos={tipPos}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 16 : 20} />
      {children}
    </button>
  );
}

/** An action written as a link inside a line of text. */
export function LinkButton({
  className,
  type = 'button',
  tip,
  tipPos,
  ...rest
}: Native) {
  return (
    <button
      type={type}
      className={classes('ui-link', className)}
      data-tip={tip}
      data-tip-pos={tipPos}
      {...rest}
    />
  );
}
