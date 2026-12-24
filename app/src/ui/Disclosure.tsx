import { useId, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { StatusSymbol } from './StatusSymbol';

/** A headed section that folds: the chevron and `aria-expanded` say whether it is open. */
export function Disclosure({
  title,
  icon,
  aside,
  tone,
  defaultOpen = false,
  open,
  onToggle,
  className = '',
  children,
}: {
  title: ReactNode;
  icon?: IconName;
  /** short state at the right of the head */
  aside?: ReactNode;
  /** a warning or stop symbol before the title */
  tone?: 'warn' | 'bad';
  defaultOpen?: boolean;
  /** give with `onToggle` to control it from outside */
  open?: boolean;
  onToggle?: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(defaultOpen);
  const on = open ?? own;
  const id = useId();
  return (
    <section className={`ui-disc ${className}`.trim()}>
      <h4>
        <button
          type="button"
          className="ui-disc-head"
          aria-expanded={on}
          aria-controls={on ? id : undefined}
          onClick={() => {
            setOwn(!on);
            onToggle?.(!on);
          }}
        >
          <Icon
            name="chevron-down"
            size={14}
            className={`ui-chev${on ? '' : ' shut'}`}
          />
          {tone && (
            <StatusSymbol kind={tone === 'bad' ? 'stop' : 'warn'} tone={tone} />
          )}
          {icon && <Icon name={icon} />}
          {title}
          {aside && <span className="ui-disc-aside">{aside}</span>}
        </button>
      </h4>
      {on && (
        <div id={id} className="ui-disc-body">
          {children}
        </div>
      )}
    </section>
  );
}

/** Folded-away longer text: details, licences, help. */
export function Fold({
  summary,
  className = '',
  open,
  children,
}: {
  summary: ReactNode;
  className?: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className={`ui-fold ${className}`.trim()} open={open}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
