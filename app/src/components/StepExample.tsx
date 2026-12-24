// The example of a dev step: the printed object drawn in 3D (devScene.ts) with every point to click as a numbered dot, the
// current one large, in the colour of its kind (base plate, pin, unit, roof ridge), the part it is on outlined, and a
// close-up of the neighbourhood of the current point with an arrow. The dots sit at the marker's own corner positions
// (the corners the scorer expects); the part and the colour come from devSteps.ts.
import { useMemo } from 'react';
import { drawSolids } from '../lib/devScene';
import { DOT_KINDS, type DevSteps, type DotKind } from '../lib/devSteps';
import type { V3 } from '../lib/calibration/v3/types';

/** nominal on-screen width of an example, px (the panel is about 330 px wide) */
const DISPLAY = 330;
const DRAW_W = 320;

export function StepExample({
  ex,
  worlds,
  placed,
  cur,
}: {
  ex: DevSteps;
  /** the marker's corners (fit, then checks) */
  worlds: V3[];
  placed: boolean[];
  /** the step to click now (-1: none) */
  cur: number;
}) {
  const dr = useMemo(
    () => drawSolids(ex.solids, ex.view, DRAW_W),
    [ex.solids, ex.view],
  );
  const dots = worlds.map((w, i) => ({
    ...dr.project(w),
    i,
    kind: ex.steps[i]?.kind ?? 'unit',
    check: i >= ex.nFit,
  }));
  const step = cur >= 0 ? ex.steps[cur] : undefined;
  const curDot = cur >= 0 ? dots[cur] : undefined;
  const label = (i: number) =>
    i < ex.nFit ? `${i + 1}` : `c${i - ex.nFit + 1}`;

  const faces = (part?: string, colour?: string, sw = 1) =>
    dr.faces.map((f, k) => {
      const on = part !== undefined && f.solid === part;
      return (
        <path
          key={k}
          d={f.d}
          fill={f.fill}
          stroke={on ? colour : '#0004'}
          strokeWidth={on ? sw : 0.35}
          strokeLinejoin="round"
          data-part={f.solid}
          data-on={on || undefined}
        />
      );
    });
  const outline = (part: string, colour: string, sw: number) =>
    dr.faces
      .filter((f) => f.solid === part)
      .map((f, k) => (
        <path
          key={k}
          d={f.d}
          fill="none"
          stroke={colour}
          strokeWidth={sw}
          strokeLinejoin="round"
        />
      ));

  const Dot = ({
    d,
    scale,
    big,
  }: {
    d: (typeof dots)[number];
    scale: number;
    big: boolean;
  }) => {
    const c = DOT_KINDS[d.kind as DotKind].colour;
    const r = (big ? 10 : 5.5) * scale;
    return (
      <g
        data-corner={d.i + 1}
        data-current={big || undefined}
        opacity={big ? 1 : placed[d.i] ? 0.55 : 0.9}
      >
        {big && (
          <circle
            cx={d.x}
            cy={d.y}
            r={r * 1.55}
            fill="none"
            stroke={c}
            strokeWidth={2 * scale}
            opacity={0.55}
          />
        )}
        <circle
          cx={d.x}
          cy={d.y}
          r={r}
          fill={c}
          stroke="#fff"
          strokeWidth={1.6 * scale}
          strokeDasharray={
            d.check ? `${2.5 * scale} ${1.6 * scale}` : undefined
          }
        />
        <text
          x={d.x}
          y={d.y}
          fontSize={(big ? 11 : 7.5) * scale}
          fontWeight={700}
          fill="#fff"
          textAnchor="middle"
          dominantBaseline="central"
        >
          {label(d.i)}
        </text>
      </g>
    );
  };

  // overview
  const pad = 16;
  const b = dr.bounds;
  const ov = {
    x: b.x0 - pad,
    y: b.y0 - pad,
    w: b.x1 - b.x0 + 2 * pad,
    h: b.y1 - b.y0 + 2 * pad,
  };
  // one drawing unit is about one screen pixel; a narrow drawing is not stretched to the panel width
  const ovScale = DRAW_W / DISPLAY;
  // close-up around the current point
  let zoom: { x: number; y: number; w: number; h: number } | null = null;
  if (curDot) {
    const w = ex.zoomMm * dr.unitsPerMm(worlds[cur]);
    zoom = { x: curDot.x - w / 2, y: curDot.y - w * 0.32, w, h: w * 0.64 };
  }
  const zScale = zoom ? zoom.w / DISPLAY : 1;
  const inZoom = (d: (typeof dots)[number]) =>
    !!zoom &&
    d.x > zoom.x &&
    d.x < zoom.x + zoom.w &&
    d.y > zoom.y &&
    d.y < zoom.y + zoom.h;
  const kinds = [...new Set(ex.steps.map((s) => s.kind))] as DotKind[];
  // the arrow comes from the side with more room (towards the middle of the drawing)
  const mid = (b.x0 + b.x1) / 2;
  const side = curDot && curDot.x > mid ? -1 : 1;

  return (
    <figure className="stepexample" data-testid="step-example">
      <svg
        viewBox={`${ov.x} ${ov.y} ${ov.w} ${ov.h}`}
        style={{ maxWidth: ov.w / ovScale }}
        role="img"
        aria-label={`Example drawing of the whole piece with all ${ex.steps.length} points numbered${step ? `; the point to click now is number ${cur + 1}, on the ${DOT_KINDS[step.kind].short.toLowerCase()}` : ''}`}
      >
        {faces(step?.part, step ? DOT_KINDS[step.kind].colour : undefined, 0)}
        {step && outline(step.part, DOT_KINDS[step.kind].colour, 1.8 * ovScale)}
        {dots
          .filter((d) => d.i !== cur)
          .map((d) => (
            <Dot key={d.i} d={d} scale={ovScale} big={false} />
          ))}
        {curDot && <Dot d={curDot} scale={ovScale} big />}
      </svg>
      {zoom && curDot && step && (
        <svg
          viewBox={`${zoom.x} ${zoom.y} ${zoom.w} ${zoom.h}`}
          role="img"
          aria-label={`Close-up of the point to click now: ${step.text}`}
          data-testid="step-closeup"
        >
          {faces()}
          {outline(step.part, DOT_KINDS[step.kind].colour, 2.2 * zScale)}
          {dots
            .filter((d) => d.i !== cur && inZoom(d))
            .map((d) => (
              <Dot key={d.i} d={d} scale={zScale} big={false} />
            ))}
          <line
            x1={curDot.x + side * 0.2 * zoom.w}
            y1={curDot.y - 0.15 * zoom.w}
            x2={curDot.x + side * 15 * zScale}
            y2={curDot.y - 13 * zScale}
            stroke="#111"
            strokeWidth={2.4 * zScale}
            strokeLinecap="round"
          />
          <path
            d={`M${curDot.x + side * 15 * zScale} ${curDot.y - 13 * zScale} l${side * 3 * zScale} ${-11 * zScale} l${side * -11 * zScale} ${6.5 * zScale}z`}
            fill="#111"
          />
          <text
            x={curDot.x + side * 0.2 * zoom.w}
            y={curDot.y - 0.16 * zoom.w}
            fontSize={13 * zScale}
            fontWeight={700}
            fill="#111"
            stroke="#fff"
            strokeWidth={3.5 * zScale}
            paintOrder="stroke"
            textAnchor="middle"
          >
            {DOT_KINDS[step.kind].short}
          </text>
          <Dot d={curDot} scale={zScale} big />
        </svg>
      )}
      <figcaption>
        {ex.caption}. Drawn from the print's own measurements, not a photo.
        <span className="legend">
          {kinds.map((k) => (
            <span key={k}>
              <i style={{ background: DOT_KINDS[k].colour }} />{' '}
              {DOT_KINDS[k].legend}
            </span>
          ))}
          {ex.steps.length > ex.nFit && (
            <span>
              <i className="dash" /> dashed outline, c1 c2 ...: check points
            </span>
          )}
        </span>
      </figcaption>
    </figure>
  );
}

/** A crop of a real photo around one clicked point, with the point marked (zoomed 2x, 220 x 140 px). */
export function RealCrop({
  url,
  imgW,
  x,
  y,
}: {
  url: string;
  imgW: number;
  x: number;
  y: number;
}) {
  const w = 220,
    h = 140,
    z = 2;
  return (
    <div
      className="realcrop"
      data-testid="real-crop"
      style={{
        width: w,
        height: h,
        backgroundImage: `url(${url})`,
        backgroundSize: `${imgW * z}px auto`,
        backgroundPosition: `${w / 2 - x * z}px ${h / 2 - y * z}px`,
      }}
    >
      <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <circle
          cx={w / 2}
          cy={h / 2}
          r={9}
          fill="none"
          stroke="#fff"
          strokeWidth={3}
        />
        <circle
          cx={w / 2}
          cy={h / 2}
          r={9}
          fill="none"
          stroke="#ff2d55"
          strokeWidth={1.6}
        />
        <circle cx={w / 2} cy={h / 2} r={1.6} fill="#ff2d55" />
      </svg>
    </div>
  );
}
