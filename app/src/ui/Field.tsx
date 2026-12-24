import type {
  InputHTMLAttributes,
  ReactNode,
  Ref,
  SelectHTMLAttributes,
} from 'react';

/** A label above (or, with `inline`, beside) its control, with an optional hint or error below. */
export function Field({
  label,
  inline,
  hint,
  error,
  children,
}: {
  label: ReactNode;
  inline?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className={`ui-field${inline ? ' inline' : ''}`}>
      <span className="ui-field-label">{label}</span>
      {children}
      {hint && <span className="ui-field-hint">{hint}</span>}
      {error && <span className="ui-field-error">{error}</span>}
    </label>
  );
}

/** Text, number, search. `unit` is written right after the box and never wraps away from it. */
export function TextField({
  unit,
  className = '',
  type = 'text',
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  ref?: Ref<HTMLInputElement>;
  type?: 'text' | 'number' | 'search' | 'url' | 'email';
  unit?: string;
}) {
  const input = (
    <input type={type} className={`ui-input ${className}`.trim()} {...rest} />
  );
  return unit ? (
    <span className="ui-unit">
      {input}
      {unit}
    </span>
  ) : (
    input
  );
}

export function SelectField({
  className = '',
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  ref?: Ref<HTMLSelectElement>;
}) {
  return (
    <select className={`ui-input ui-select ${className}`.trim()} {...rest} />
  );
}
