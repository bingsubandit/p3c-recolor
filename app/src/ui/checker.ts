// The one drawing of a see-through colour: small squares of the print over white and over the dark tone
// (lib/checker.ts). `ui-checker` (ui.css) reads these.
import type { CSSProperties } from 'react';

export const checkerStyle = (light: string, dark: string): CSSProperties =>
  ({ '--checker-light': light, '--checker-dark': dark }) as CSSProperties;
