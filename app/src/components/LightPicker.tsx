import { useEffect, useRef, useState } from 'react';
import {
  LIGHT_PRESETS,
  presetOf,
  type LightDir,
  type LightId,
} from '../lib/viewerLighting';
import { Icon } from './Icon';

/** Lighting preset menu (floating next to Reset view): one radio item per preset, the rationale in its tooltip. */
export function LightMenu({
  value,
  onChange,
}: {
  value: LightId;
  onChange: (id: LightId) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="light-menu" ref={root}>
      <button
        type="button"
        className="ui-btn ghost"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Lighting: ${presetOf(value).label}`}
        data-tip="Lighting of the 3D view"
        onClick={() => setOpen(!open)}
      >
        <Icon name="sun" />
        {presetOf(value).label}
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="ui-dd" role="menu" aria-label="Lighting">
          {LIGHT_PRESETS.map((p) => (
            <button
              type="button"
              key={p.id}
              role="menuitemradio"
              aria-checked={p.id === value}
              data-tip={p.rationale}
              data-tip-pos="start"
              onClick={() => {
                setOpen(false);
                onChange(p.id);
              }}
            >
              <span className="chk">
                {p.id === value && <Icon name="check" />}
              </span>
              {p.label}
              {p.id === 'colour-true' && <small> (default)</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const R = 30; // dial radius, px

/** Dial position of a light: centre is straight above (el 90), the rim the horizon, the bottom is the camera side. */
export function dialPoint(d: LightDir): { x: number; y: number } {
  const r = ((90 - d.el) / 90) * R;
  const a = (d.az * Math.PI) / 180;
  return { x: r * Math.sin(a), y: r * Math.cos(a) };
}

/** Inverse of `dialPoint` for a point (x right, y down) from the dial centre, clamped to the rim. */
export function dialDir(x: number, y: number): LightDir {
  const r = Math.min(R, Math.hypot(x, y));
  const az = r < 1e-6 ? 0 : (Math.atan2(x, y) * 180) / Math.PI;
  return { az, el: 90 - (r / R) * 90 };
}

/**
 * Light direction control: a small top-down dial in the viewport corner. Drag the dot: its angle is the azimuth
 * seen from above (bottom = from the camera's side), its distance from the centre the elevation (centre =
 * overhead, rim = at the horizon). Arrow keys nudge it, double-click returns to the preset's own direction.
 */
export function LightDial({
  dir,
  onChange,
  onReset,
}: {
  dir: LightDir;
  onChange: (d: LightDir) => void;
  onReset: () => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const at = (e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect();
    const k = (2 * (R + 6)) / b.width;
    onChange(
      dialDir(
        (e.clientX - b.left - b.width / 2) * k,
        (e.clientY - b.top - b.height / 2) * k,
      ),
    );
  };
  const p = dialPoint(dir);
  const nudge = (e: React.KeyboardEvent) => {
    const step = 10;
    const d = { ...dir };
    if (e.key === 'ArrowLeft') d.az -= step;
    else if (e.key === 'ArrowRight') d.az += step;
    else if (e.key === 'ArrowUp') d.el = Math.min(90, d.el + step);
    else if (e.key === 'ArrowDown') d.el = Math.max(0, d.el - step);
    else return;
    e.preventDefault();
    onChange(d);
  };
  return (
    <div
      className="light-dial"
      data-tip="Drag to move the light"
      data-tip-pos="start"
    >
      <svg
        ref={svg}
        viewBox={`${-R - 6} ${-R - 6} ${2 * (R + 6)} ${2 * (R + 6)}`}
        width={72}
        height={72}
        role="slider"
        tabIndex={0}
        aria-label="Light direction"
        aria-valuetext={`${Math.round(dir.az)} degrees around, ${Math.round(dir.el)} degrees up`}
        aria-valuenow={Math.round(dir.el)}
        aria-valuemin={0}
        aria-valuemax={90}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          at(e);
        }}
        onPointerMove={(e) => e.buttons && at(e)}
        onDoubleClick={onReset}
        onKeyDown={nudge}
      >
        <circle r={R} className="dial-bg" />
        <circle r={R / 2} className="dial-ring" />
        <path d={`M-4 ${R + 4} L0 ${R - 2} L4 ${R + 4}`} className="dial-cam" />
        <line x1={0} y1={0} x2={p.x} y2={p.y} className="dial-ray" />
        <circle cx={p.x} cy={p.y} r={5} className="dial-dot" />
      </svg>
    </div>
  );
}
