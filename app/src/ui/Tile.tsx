import type { ReactNode } from 'react';
import { StatusSymbol } from './StatusSymbol';

/** A card: a picture over a few words. `tone` marks what to look at (`warn`) or what stops the user (`bad`). */
export function Tile({
  picture,
  tone,
  testId,
  children,
}: {
  picture?: ReactNode;
  tone?: 'warn' | 'bad';
  testId?: string;
  children: ReactNode;
}) {
  return (
    <figure className={`ui-tile${tone ? ` ${tone}` : ''}`} data-testid={testId}>
      {picture}
      <figcaption>
        {tone && (
          <StatusSymbol kind={tone === 'bad' ? 'stop' : 'warn'} tone={tone} />
        )}
        <span>{children}</span>
      </figcaption>
    </figure>
  );
}
