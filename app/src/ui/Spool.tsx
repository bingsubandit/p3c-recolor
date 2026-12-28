import { useId } from 'react';
import type { Ring } from '../lib/setupStatus';

/** Radius of the filament in the 48 unit box. */
const BODY = 17.6;

/** The filament spool: the filament's colour in a ring that is solid when calibrated and dashed when estimated. */
export function Spool({
  hex,
  ring,
  size = 26,
  label,
  dark,
}: {
  hex: string;
  /** a see-through filament: `hex` is it over white, this over the checker's dark tone */
  dark?: string;
  ring: Ring;
  size?: number;
  label?: string;
}) {
  const checker = useId();
  const name = [label, dark && 'transparent'].filter(Boolean).join(', ');
  return (
    <svg
      className={`spool ${ring}`}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      focusable="false"
      {...(name
        ? { role: 'img', 'aria-label': name }
        : { 'aria-hidden': true })}
    >
      {dark && (
        // four whole squares across the body
        <pattern
          id={checker}
          patternUnits="userSpaceOnUse"
          x={24 - BODY}
          y={24 - BODY}
          width={BODY}
          height={BODY}
        >
          <rect width={BODY} height={BODY} fill={hex} />
          <rect width={BODY / 2} height={BODY / 2} fill={dark} />
          <rect
            x={BODY / 2}
            y={BODY / 2}
            width={BODY / 2}
            height={BODY / 2}
            fill={dark}
          />
        </pattern>
      )}
      <circle className="spoolring" cx="24" cy="24" r="22.3" />
      <circle
        className="spoolbody"
        cx="24"
        cy="24"
        r={BODY}
        fill={dark ? `url(#${checker})` : hex}
      />
      <circle className="spoolwind" cx="24" cy="24" r="14.2" />
      <circle className="spoolwind" cx="24" cy="24" r="10.8" />
      <circle className="spoolhub" cx="24" cy="24" r="6.4" />
    </svg>
  );
}
