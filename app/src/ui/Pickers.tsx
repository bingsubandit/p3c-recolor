import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { checkerStyle } from './checker';

type Native = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> & {
  ref?: Ref<HTMLInputElement>;
};

/** A file chooser that is opened by another control: call `ref.current.click()`, or wrap it in `FileButton`. */
export function FilePicker(props: Native) {
  return <input type="file" hidden {...props} />;
}

/** A button-looking label that opens the file chooser. */
export function FileButton({
  children,
  variant = 'plain',
  ...input
}: Native & { children: ReactNode; variant?: 'main' | 'plain' }) {
  return (
    <label className={`ui-btn ui-file${variant === 'main' ? ' primary' : ''}`}>
      {children}
      <input type="file" className="ui-hidden-input" {...input} />
    </label>
  );
}

/** A swatch that opens the system colour picker. `color` is the data colour shown. */
export function ColorPicker({
  color,
  title,
  size = 'md',
  dark,
  ...input
}: Native & {
  color: string;
  /** a see-through colour: `color` is it over white, this over the checker's dark tone */
  dark?: string;
  title?: string;
  size?: 'md' | 'lg';
}) {
  return (
    <label
      className={`ui-swatch pick ${size}${dark ? ' ui-checker' : ''}`}
      style={dark ? checkerStyle(color, dark) : { background: color }}
      title={title}
    >
      <input type="color" className="ui-hidden-input" {...input} />
    </label>
  );
}
