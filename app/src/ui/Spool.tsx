import type { Ring } from '../lib/setupStatus';

/** The filament spool: the filament's colour in a ring that is solid when calibrated and dashed when estimated. */
export function Spool({
  hex,
  ring,
  size = 26,
  label,
}: {
  hex: string;
  ring: Ring;
  size?: number;
  label?: string;
}) {
  return (
    <svg
      className={`spool ${ring}`}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      focusable="false"
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      <circle className="spoolring" cx="24" cy="24" r="22.3" />
      <circle className="spoolbody" cx="24" cy="24" r="17.6" fill={hex} />
      <circle className="spoolwind" cx="24" cy="24" r="14.2" />
      <circle className="spoolwind" cx="24" cy="24" r="10.8" />
      <circle className="spoolhub" cx="24" cy="24" r="6.4" />
    </svg>
  );
}
