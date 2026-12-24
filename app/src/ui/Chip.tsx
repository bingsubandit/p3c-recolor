import type { ReactNode } from 'react';

export type ChipTone = 'plain' | 'ok' | 'warn' | 'bad';

/** A short state in a pill. Status tones come with a symbol or a word, never colour alone. */
export function Chip({
  tone = 'plain',
  title,
  children,
}: {
  tone?: ChipTone;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span className={`ui-chip ${tone}`} title={title}>
      {children}
    </span>
  );
}
