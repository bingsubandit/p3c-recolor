import type { ReactNode } from 'react';

/** Two or three buttons side by side of which one is pressed: which view is shown. */
export function Toggle<T extends string>({
  name,
  value,
  options,
  onChange,
  className = '',
}: {
  name: string;
  value: T;
  options: readonly { value: T; label: ReactNode; tip?: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      className={`ui-toggle ${className}`.trim()}
      role="group"
      aria-label={name}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          data-tip={o.tip}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
