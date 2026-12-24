import type { HTMLAttributes, ReactNode } from 'react';

/**
 * A pressable row of a list that holds its own controls (which is why it is not a button): a click or Enter or
 * Space on the row itself presses it. `current` marks the one whose details are open.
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
      tabIndex={0}
      aria-current={current ? 'true' : undefined}
      aria-label={label}
      onClick={onPress}
      onKeyDown={(e) => {
        if (
          e.target === e.currentTarget &&
          (e.key === 'Enter' || e.key === ' ')
        ) {
          e.preventDefault();
          e.currentTarget.click();
        }
      }}
      {...rest}
    >
      {children}
    </div>
  );
}
