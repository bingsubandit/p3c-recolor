import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

interface Props {
  /** which side of the handle the panel it sizes is on (default right) */
  side?: 'left' | 'right';
  /** width of that panel, px */
  value: number;
  min: number;
  max: number;
  onChange: (px: number) => void;
  /** double click / Enter on the handle */
  onReset: () => void;
  label?: string;
}

const STEP = 16;

/** Vertical drag handle between the viewer and a side panel. */
export function Splitter({
  side = 'right',
  value,
  min,
  max,
  onChange,
  onReset,
  label = 'Resize side panel',
}: Props) {
  const [drag, setDrag] = useState(false);
  // the panel's outer edge: the workspace's own left or right edge
  const edge = useRef(0);
  const sign = side === 'left' ? 1 : -1;
  const clamp = (w: number) => Math.min(max, Math.max(min, Math.round(w)));
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const main = e.currentTarget.parentElement!.getBoundingClientRect();
    edge.current = side === 'left' ? main.left : main.right;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(true);
    e.preventDefault();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag) onChange(clamp(sign * (e.clientX - edge.current)));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    setDrag(false);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    const delta = e.shiftKey ? STEP * 4 : STEP;
    if (k === 'ArrowLeft') onChange(clamp(value - sign * delta));
    else if (k === 'ArrowRight') onChange(clamp(value + sign * delta));
    else if (k === 'Home') onChange(min);
    else if (k === 'End') onChange(max);
    else if (k === 'Enter') onReset();
    else return;
    e.preventDefault();
  };
  return (
    <div
      className={`splitter ${side} ${drag ? 'drag' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      title="Drag to resize (double-click to reset)"
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={key}
    />
  );
}
