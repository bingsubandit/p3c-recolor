import type { ReactNode } from 'react';

const Symbol48 = ({ children }: { children: ReactNode }) => (
  <svg
    className="printsym"
    viewBox="0 0 48 48"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

/** A cube standing on the bed with an arrow up: print it this way round. */
export const SideUp = () => (
  <Symbol48>
    <path d="M24 14l11 6v13l-11 6-11-6V20zM13 20l11 6 11-6M24 26v13" />
    <path d="M24 13V3M20 7l4-4 4 4M4 45h40" />
  </Symbol48>
);

/** Three nested corners and infill: at least three walls. */
export const Walls = () => (
  <Symbol48>
    <g className="heavy">
      <path d="M5 44V12a7 7 0 0 1 7-7h32" />
      <path d="M14 44V18a4 4 0 0 1 4-4h26" />
      <path d="M23 44V25a2 2 0 0 1 2-2h19" />
    </g>
    <path className="infill" d="M30 40l10-10M36 44l8-8" />
  </Symbol48>
);

/** Stacked layers with a height arrow. */
export const Layers = () => (
  <Symbol48>
    <path className="heavy" d="M5 14h27M5 22h27M5 30h27M5 38h27" />
    <path d="M41 11v30M37 15l4-4 4 4M37 37l4 4 4-4" />
  </Symbol48>
);
