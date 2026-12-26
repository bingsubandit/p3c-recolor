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

/** A tile that is a button: pick a thing by its picture and name. Lay them out in `.ui-picks`. */
export function PickTile({
  picture,
  onClick,
  children,
}: {
  picture: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="ui-pick" onClick={onClick}>
      {picture}
      <span>{children}</span>
    </button>
  );
}
