import type { ReactNode } from 'react';
import { Button } from './Button';

/** A page of the phone's sheet: a title bar with the way back, then its content. Escape goes back. */
export function SheetPage({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="ui-page"
      role="dialog"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onBack();
      }}
    >
      <header className="ui-page-head" data-sheet-grip>
        <Button
          variant="quiet"
          icon="arrow-left"
          aria-label="Back to palette"
          onClick={onBack}
        >
          Palette
        </Button>
        <h2>{title}</h2>
      </header>
      <div className="ui-page-body">{children}</div>
    </div>
  );
}
