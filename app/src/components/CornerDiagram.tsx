// A small schematic of the corners to click (elevation for the front view F, plan for the overhead view T), drawn from
// the plate's own corner positions. Each corner is a numbered dot; the corner to click now is ringed in red. The drawing
// is not to scale: a long piece is squeezed so that the numbers never overlap.
import type { V3 } from '../lib/calibration/v3/types';

/** How the plan view is turned to match the photo: 'rot180' = K half up, 'x-up' = first unit at the bottom. */
export type DiagramOrient = 'normal' | 'rot180' | 'x-up';

interface P {
  x: number;
  y: number;
}
const hull = (pts: P[]): P[] => {
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (s.length < 3) return s;
  const cross = (o: P, a: P, b: P) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (arr: P[]) => {
    const h: P[] = [];
    for (const p of arr) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0)
        h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(s), ...half([...s].reverse())];
};

export function CornerDiagram({
  view,
  worlds,
  nFit,
  done,
  cur,
  orient = 'normal',
  caption,
}: {
  view: 'F' | 'T';
  worlds: V3[];
  nFit: number;
  done: boolean[];
  /** the corner to click now (-1: none) */
  cur: number;
  orient?: DiagramOrient;
  caption?: string;
}) {
  const proj = (w: V3): P => {
    if (view === 'F') return { x: w[0] + 0.5 * w[1], y: -(w[2] + 0.35 * w[1]) };
    if (orient === 'rot180') return { x: -w[0], y: w[1] };
    if (orient === 'x-up') return { x: -w[1], y: -w[0] };
    return { x: w[0], y: -w[1] };
  };
  const raw = worlds.map(proj);
  const W = 320,
    pad = 22;
  const xs = raw.map((p) => p.x),
    ys = raw.map((p) => p.y);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys);
  const rx = Math.max(1e-6, Math.max(...xs) - x0),
    ry = Math.max(1e-6, Math.max(...ys) - y0);
  // keep the true shape as far as it is readable, squeeze a long piece, never below 110 px high
  const H = Math.max(110, Math.min(220, ((W - 2 * pad) * ry) / rx + 2 * pad));
  const pts = raw.map((p) => ({
    x: pad + ((p.x - x0) / rx) * (W - 2 * pad),
    y: pad + ((p.y - y0) / ry) * (H - 2 * pad),
  }));
  // corners that fall on (nearly) the same spot in this projection are pushed apart (a few relaxation passes), so
  // that every number is readable
  const MIN = 26;
  for (let pass = 0; pass < 12; pass++)
    for (let j = 1; j < pts.length; j++)
      for (let i = 0; i < j; i++) {
        const dx = pts[j].x - pts[i].x,
          dy = pts[j].y - pts[i].y;
        const d = Math.hypot(dx, dy);
        if (d >= MIN) continue;
        const [ux, uy] = d < 1e-6 ? [0, 1] : [dx / d, dy / d];
        const k = (MIN - d) / 2;
        pts[i] = { x: pts[i].x - ux * k, y: pts[i].y - uy * k };
        pts[j] = { x: pts[j].x + ux * k, y: pts[j].y + uy * k };
      }
  const dy0 = Math.max(0, 16 - Math.min(...pts.map((p) => p.y)));
  const dx0 = Math.max(0, 16 - Math.min(...pts.map((p) => p.x)));
  for (const p of pts) {
    p.y += dy0;
    p.x += dx0;
  }
  // room for corners that were pushed below the drawing
  const Hv = Math.max(H, Math.max(...pts.map((p) => p.y)) + 16);
  const Wv = Math.max(W, Math.max(...pts.map((p) => p.x)) + 16);
  const body = hull(pts.slice(0, nFit));
  return (
    <figure className="cornerdiagram">
      <svg
        viewBox={`0 0 ${Wv} ${Hv}`}
        role="img"
        aria-label={`Diagram of the corners: corner ${cur + 1} is next`}
      >
        <rect width={Wv} height={Hv} rx={6} fill="#f4f2ec" stroke="#e4e2dc" />
        {body.length > 2 && (
          <polygon
            points={body.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="#e7e3d8"
            stroke="#b9b4a6"
            strokeDasharray="4 3"
          />
        )}
        {pts.map((p, i) => {
          const isCur = i === cur;
          const isCheck = i >= nFit;
          const fill = done[i] ? '#30d158' : isCur ? '#ff2d55' : '#8a8a8a';
          return (
            <g key={i} data-corner={i + 1} data-current={isCur || undefined}>
              {isCur && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={17}
                  fill="none"
                  stroke="#ff2d55"
                  strokeWidth={3}
                />
              )}
              {isCheck ? (
                <rect
                  x={p.x - 11}
                  y={p.y - 11}
                  width={22}
                  height={22}
                  rx={3}
                  fill={isCur ? '#ff2d55' : done[i] ? '#30d158' : '#64d2ff'}
                />
              ) : (
                <circle cx={p.x} cy={p.y} r={11} fill={fill} />
              )}
              <text
                x={p.x}
                y={p.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={isCheck ? 11 : 13}
                fontWeight={700}
                fill={isCheck && !isCur && !done[i] ? '#124' : '#fff'}
              >
                {isCheck ? `c${i - nFit + 1}` : i + 1}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        {caption ? `${caption}. ` : ''}Not to scale. Square c1, c2 = check
        corners.
      </figcaption>
    </figure>
  );
}
