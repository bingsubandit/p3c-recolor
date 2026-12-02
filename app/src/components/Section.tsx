import type { ReactNode } from 'react';

/** Collapsible side-panel section. */
export function Section({
  title,
  defaultOpen = false,
  aside,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="panel section" open={defaultOpen}>
      <summary>
        <h2>{title}</h2>
        {aside && <span className="aside">{aside}</span>}
      </summary>
      <div className="body">{children}</div>
    </details>
  );
}
