import { ICON_PATHS, type IconName } from '../lib/iconPaths';

export type { IconName };

/** Inline Lucide icon (24 px grid drawn at 16 px; `sm` 14, `lg` 20). Decorative: the control carries the name. */
export function Icon({
  name,
  size = 16,
  className = '',
}: {
  name: IconName;
  size?: 14 | 16 | 20 | 28;
  className?: string;
}) {
  return (
    <svg
      className={`ic ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }}
    />
  );
}
