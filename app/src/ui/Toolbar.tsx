import type { HTMLAttributes, Ref } from 'react';

/** A floating group of tools or settings over the stage, named for screen readers. */
export function Toolbar({
  name,
  column,
  className = '',
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  ref?: Ref<HTMLDivElement>;
  name: string;
  /** a narrow upright rail of icon buttons */
  column?: boolean;
}) {
  return (
    <div
      className={`ui-toolbar${column ? ' column' : ''} ${className}`.trim()}
      role="group"
      aria-label={name}
      {...rest}
    />
  );
}
