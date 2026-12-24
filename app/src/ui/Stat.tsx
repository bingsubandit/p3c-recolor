import type { ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';

/** One figure with its name, and a line of context below. */
export function Stat({
  icon,
  label,
  value,
  note,
  testId,
}: {
  icon: IconName;
  label: string;
  value: ReactNode;
  note?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="ui-stat" data-testid={testId}>
      <span className="ui-stat-label">
        <Icon name={icon} size={14} />
        {label}
      </span>
      <span className="ui-stat-value">{value}</span>
      {note && <span className="ui-stat-note">{note}</span>}
    </div>
  );
}
