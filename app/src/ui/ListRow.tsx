import type { HTMLAttributes, ReactNode } from 'react';

/**
 * A pressable row of a list that holds its own controls (which is why the row is not itself a button): a click on
 * the row, or its own button from the keyboard, presses it. `current` marks the one whose details are open.
 */
export function ListRow({
  label,
  current,
  onPress,
  className = '',
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, 'onClick'> & {
  label: string;
  current: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className={`ui-listrow ${className}`.trim()}
      onClick={onPress}
      {...rest}
    >
      {/* the row's action for the keyboard and screen readers; its click reaches the row's */}
      <button
        type="button"
        className="ui-rowopen vh"
        aria-label={label}
        aria-current={current ? 'true' : undefined}
      />
      {children}
    </div>
  );
}
