import type { SymbolKind, Tone } from '../lib/setupStatus';

const PATHS: Record<SymbolKind, React.ReactNode> = {
  done: (
    <>
      <circle cx="12" cy="12" r="11" fill="currentColor" />
      <path d="m6.8 12.4 3.4 3.4 7-7.2" className="knock" />
    </>
  ),
  estimate: <circle cx="12" cy="12" r="9.5" strokeDasharray="4.2 3.26" />,
  partial: (
    <>
      <circle cx="12" cy="12" r="9.5" strokeDasharray="4.2 3.26" />
      <path d="M12 12V5.5a6.5 6.5 0 1 0 6.5 6.5z" fill="currentColor" />
    </>
  ),
  elsewhere: (
    <>
      <circle cx="12" cy="12" r="11" fill="currentColor" />
      <path d="M7 10h10l-3-3M17 14H7l3 3" className="knock" />
    </>
  ),
  working: (
    <>
      <circle cx="12" cy="12" r="9" opacity="0.3" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </>
  ),
  warn: (
    <>
      <path
        d="M12 2.2 23 21.3H1z"
        fill="currentColor"
        strokeLinejoin="round"
      />
      <path d="M12 9.5v5M12 17.6v.2" className="knock" />
    </>
  ),
  stop: (
    <>
      <path
        d="M7.3 1h9.4L23 7.3v9.4L16.7 23H7.3L1 16.7V7.3z"
        fill="currentColor"
      />
      <path d="m8 8 8 8M16 8l-8 8" className="knock" />
    </>
  ),
};

/** One shape per meaning; the colour follows the tone. Decorative unless it is given a name. */
export function StatusSymbol({
  kind,
  tone,
  size = 16,
  label,
}: {
  kind: SymbolKind;
  tone?: Tone | 'bad';
  size?: number;
  label?: string;
}) {
  return (
    <svg
      className={`sym ${kind}${tone ? ` ${tone}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      focusable="false"
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      {PATHS[kind]}
    </svg>
  );
}
