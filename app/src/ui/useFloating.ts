import { useLayoutEffect, type RefObject } from 'react';

/** between the button and its panel, and between the panel and the window's edge */
const GAP = 4;
const EDGE = 8;

/** Whether part of the button is still seen: inside the window and every box that clips it. */
function inView(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.bottom <= 0 || r.top >= window.innerHeight) return false;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowY === 'visible') continue;
    const box = p.getBoundingClientRect();
    if (r.bottom <= box.top || r.top >= box.bottom) return false;
  }
  return true;
}

/**
 * Puts the panel of a menu or popover beside its button, which is the element before it. The panel goes into the
 * top layer (`popover`), so no scrolling or clipping box cuts it off, while staying where it is in the DOM for
 * focus and outside presses. It opens below; above when there is more room there; it is kept inside the window,
 * scrolls when it is taller than the room, follows scrolling, and closes when its button is scrolled away.
 */
export function useFloating(
  panel: RefObject<HTMLElement | null>,
  open: boolean,
  align: 'start' | 'end',
  close?: () => void,
) {
  useLayoutEffect(() => {
    const el = panel.current;
    const button = el?.previousElementSibling;
    if (!open || !el || !button) return;
    // without the API (old browsers) the panel is only fixed in place: the attribute alone would hide it
    if (el.showPopover) {
      el.popover = 'manual';
      el.showPopover();
    }
    const place = () => {
      const r = button.getBoundingClientRect();
      const { clientWidth: vw, clientHeight: vh } = document.documentElement;
      const w = el.offsetWidth;
      // the height without the limit set below, read without lifting it (that would lose the scroll position)
      const h = el.scrollHeight + el.offsetHeight - el.clientHeight;
      const below = vh - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const down = h <= below || below >= above;
      const room = Math.max(0, down ? below : above);
      const left = align === 'end' ? r.right - w : r.left;
      el.style.left = `${Math.max(EDGE, Math.min(left, vw - EDGE - w))}px`;
      el.style.top = `${down ? r.bottom + GAP : r.top - GAP - Math.min(h, room)}px`;
      el.style.maxHeight = `${room}px`;
    };
    place();
    const follow = (e?: Event) => {
      if (e && el.contains(e.target as Node)) return;
      if (e?.type === 'scroll' && !inView(button)) close?.();
      else place();
    };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    const sized =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => place());
    sized?.observe(el);
    for (const c of el.children) sized?.observe(c);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      sized?.disconnect();
    };
  }, [panel, open, align, close]);
}
