import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';

/** The heights a sheet rests at, lowest first. */
export const SNAPS = ['peek', 'half', 'full'] as const;
export type SheetSnap = (typeof SNAPS)[number];
const NAMES: Record<SheetSnap, string> = {
  peek: 'low',
  half: 'half',
  full: 'full',
};

/** pointer travel (px) up to which a press is a tap */
const SLOP_PX = 4;
/** upward or downward speed (px per ms) from which a release is a flick to the next height that way */
export const FLICK_PX_MS = 0.5;
/** the speed is that of the last stretch of the drag, ms */
const FLICK_WINDOW_MS = 100;
/** what stays uncovered above a full sheet, px */
export const SHEET_GAP_PX = 24;
/** things in a grip area that keep their own presses */
const OWN_PRESS = 'button, a, input, select, textarea, label, [role="menu"]';

/**
 * Where a released sheet settles: a flick goes to the next height in its direction, anything slower to the nearest.
 * Null dismisses (only when `dismissable`): a flick down at or below the lowest, or a release under half of it.
 * `velocity` is positive upwards.
 */
export function settleSheet(
  height: number,
  velocity: number,
  heights: Record<SheetSnap, number>,
  dismissable = false,
): SheetSnap | null {
  const down = velocity <= -FLICK_PX_MS;
  if (
    dismissable &&
    (height < heights.peek / 2 || (down && height <= heights.peek))
  )
    return null;
  if (velocity >= FLICK_PX_MS)
    return SNAPS.find((s) => heights[s] > height) ?? 'full';
  if (down) return SNAPS.findLast((s) => heights[s] < height) ?? 'peek';
  return SNAPS.reduce((a, b) =>
    Math.abs(heights[b] - height) < Math.abs(heights[a] - height) ? b : a,
  );
}

/**
 * The bottom sheet of the phone layout: it lies over the foot of its parent, is dragged by its handle or by any
 * `data-sheet-grip` area (tap and arrow keys do the same) and rests low, half or full. Its content scrolls inside.
 * The heights are CSS (`--sheet-peek`, half and all of the parent), so a moving browser bar needs no script.
 * `docked` is the landscape form: a column at the side, always open.
 */
export function Sheet({
  snap,
  onSnap,
  onDismiss,
  docked = false,
  children,
}: {
  snap: SheetSnap;
  onSnap: (snap: SheetSnap) => void;
  /** given while the sheet shows something temporary: dragging it away calls this */
  onDismiss?: () => void;
  docked?: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    y: number;
    from: number;
    moved: boolean;
    trail: { y: number; t: number }[];
  } | null>(null);
  /** the last press was a drag: the click that may follow it is not a tap */
  const dragged = useRef(false);
  /** the height under the finger, px; null = resting at `snap` */
  const [held, setHeld] = useState<number | null>(null);

  const heights = (): Record<SheetSnap, number> => {
    const all = root.current!.parentElement!.clientHeight;
    return {
      peek: probe.current!.offsetHeight,
      half: all / 2,
      full: all - SHEET_GAP_PX,
    };
  };
  const at = (e: PointerEvent) => {
    const d = drag.current!;
    const h = heights();
    return Math.min(
      h.full,
      Math.max(onDismiss ? 0 : h.peek, d.from + d.y - e.clientY),
    );
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const el = e.target as Element;
    dragged.current = false;
    const handle = el.closest('.ui-sheet-handle');
    if (
      docked ||
      e.button !== 0 ||
      (!handle && (!el.closest('[data-sheet-grip]') || el.closest(OWN_PRESS)))
    )
      return;
    // a mouse would leave the sheet upwards before the first move; on the pressed element a tap stays its click
    el.setPointerCapture?.(e.pointerId);
    drag.current = {
      id: e.pointerId,
      y: e.clientY,
      from: root.current!.offsetHeight,
      moved: false,
      trail: [{ y: e.clientY, t: e.timeStamp }],
    };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.abs(e.clientY - d.y) <= SLOP_PX) return;
      d.moved = true;
      dragged.current = true;
    }
    d.trail.push({ y: e.clientY, t: e.timeStamp });
    while (d.trail.length > 2 && e.timeStamp - d.trail[0].t > FLICK_WINDOW_MS)
      d.trail.shift();
    setHeld(at(e));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.moved) {
      const first = d.trail[0];
      const dt = e.timeStamp - first.t;
      // a finger that stopped before lifting is no flick
      const still = e.timeStamp - d.trail.at(-1)!.t > FLICK_WINDOW_MS;
      const velocity = dt > 0 && !still ? (first.y - e.clientY) / dt : 0;
      const to = settleSheet(at(e), velocity, heights(), !!onDismiss);
      if (to === null) onDismiss!();
      else onSnap(to);
    }
    drag.current = null;
    setHeld(null);
  };
  const cancel = () => {
    drag.current = null;
    setHeld(null);
  };
  const key = (e: KeyboardEvent) => {
    const i = SNAPS.indexOf(snap);
    if (e.key === 'ArrowUp') onSnap(SNAPS[Math.min(i + 1, 2)]);
    else if (e.key === 'ArrowDown') {
      if (i === 0) onDismiss?.();
      else onSnap(SNAPS[i - 1]);
    } else if (e.key === 'Home') onSnap('full');
    else if (e.key === 'End') onSnap('peek');
    else if (e.key === 'Escape' && onDismiss) onDismiss();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={root}
      className={`ui-sheet${docked ? ' docked' : ''}${held === null ? '' : ' held'}`}
      data-snap={snap}
      style={held === null ? undefined : { height: held }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
    >
      {!docked && (
        <button
          type="button"
          className="ui-sheet-handle"
          aria-label={`Panel height: ${NAMES[snap]}`}
          aria-keyshortcuts="ArrowUp ArrowDown Home End"
          onClick={(e) => {
            // detail 0 = from the keyboard
            if (e.detail !== 0 && dragged.current) return;
            onSnap(snap === 'half' ? 'full' : 'half');
          }}
          onKeyDown={key}
        >
          <i aria-hidden="true" />
        </button>
      )}
      <div ref={probe} className="ui-sheet-probe" aria-hidden="true" />
      {children}
    </div>
  );
}
