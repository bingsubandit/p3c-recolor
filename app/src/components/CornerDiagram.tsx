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

/** Optional drawing of a print from above (T1): the base and the units, in the same bed mm as the corner worlds. */
export interface DiagramPlan {
  base: { x0: number; y0: number; x1: number; y1: number };
  units: {
    id: string;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    xsplit?: number;
    fill: string | [string, string];
  }[];
}

export function CornerDiagram({
  view,
  worlds,
  nFit,
  done,
  cur,
  orient = 'normal',
  caption,
  plan,
}: {
  view: 'F' | 'T';
  worlds: V3[];
  nFit: number;
  done: boolean[];
  /** the corner to click now (-1: none) */
  cur: number;
  orient?: DiagramOrient;
  caption?: string;
  plan?: DiagramPlan;
}) {
  const proj = (w: V3): P => {
    if (view === 'F') return { x: w[0] + 0.5 * w[1], y: -(w[2] + 0.35 * w[1]) };
    if (orient === 'rot180') return { x: -w[0], y: w[1] };
    if (orient === 'x-up') return { x: -w[1], y: -w[0] };
    return { x: w[0], y: -w[1] };
  };
  // Plate A' row piece, front view: draw the piece itself (wall, roof, the white end pins and the base), so it is clear
  // that the corners sit on the first and last UNIT, 6 mm inside the ends of the piece, not at the ends of the white pins.
  const profile =
    view === 'F' &&
    nFit === 6 &&
    worlds.length === 8 &&
    worlds[0][1] === worlds[1][1] &&
    worlds[7][0] > worlds[5][0];
  const extra: V3[] = profile
    ? (() => {
        const y = worlds[0][1],
          xa = worlds[6][0],
          xb = worlds[7][0],
          run = worlds[4][1] - y;
        return [
          [xa, y, worlds[0][2]],
          [xa, y, worlds[1][2]],
          [xa, y + run, worlds[4][2]],
          [xb, y, worlds[0][2]],
          [xb, y, worlds[1][2]],
          [xb, y + run, worlds[4][2]],
        ] as V3[];
      })()
    : [];
  // plan rectangles: 4 corners of the base, then of each unit (tiles: the K half and the W half)
  const rects: { fill: string; w: V3[]; id: string }[] = plan
    ? [
        {
          id: 'base',
          fill: '#3b3b3b',
          w: [
            [plan.base.x0, plan.base.y0, 0],
            [plan.base.x1, plan.base.y0, 0],
            [plan.base.x1, plan.base.y1, 0],
            [plan.base.x0, plan.base.y1, 0],
          ],
        },
        ...plan.units.flatMap((u) => {
          const r = (xa: number, xb: number, fill: string, id: string) => ({
            id,
            fill,
            w: [
              [xa, u.y0, 0],
              [xb, u.y0, 0],
              [xb, u.y1, 0],
              [xa, u.y1, 0],
            ] as V3[],
          });
          return typeof u.fill === 'string'
            ? [r(u.x0, u.x1, u.fill, u.id)]
            : [
                r(u.x0, u.xsplit!, '#222', `${u.id} K`),
                r(u.xsplit!, u.x1, u.fill[1], `${u.id} W`),
              ];
        }),
      ]
    : [];
  const rectW = rects.flatMap((r) => r.w);
  const raw = [...worlds, ...extra, ...rectW].map(proj);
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
  const all = raw.map((p) => ({
    x: pad + ((p.x - x0) / rx) * (W - 2 * pad),
    y: pad + ((p.y - y0) / ry) * (H - 2 * pad),
  }));
  const pts = all.slice(0, worlds.length);
  const ex = all.slice(worlds.length, worlds.length + extra.length);
  const rectPx = all.slice(worlds.length + extra.length);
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
  for (const p of [...pts, ...ex, ...rectPx]) {
    p.y += dy0;
    p.x += dx0;
  }
  // room for corners that were pushed below the drawing
  const Hv = Math.max(H, Math.max(...pts.map((p) => p.y)) + 16);
  const Wv = Math.max(W, Math.max(...pts.map((p) => p.x)) + 16);
  const body = hull(pts.slice(0, nFit));
  const poly = (a: P[]) => a.map((p) => `${p.x},${p.y}`).join(' ');
  return (
    <figure className="cornerdiagram">
      <svg
        viewBox={`0 0 ${Wv} ${Hv}`}
        role="img"
        aria-label={`Diagram of the corners: corner ${cur + 1} is next`}
      >
        <rect
          width={Wv}
          height={Hv}
          rx={6}
          fill={profile ? '#dbe3ee' : '#f4f2ec'}
          stroke="#e4e2dc"
        />
        {profile && (
          <g data-profile>
            <polygon
              points={poly([pts[6], pts[7], ex[3], ex[0]])}
              fill="#3a3a3a"
              stroke="#222"
            />
            <polygon
              points={poly([ex[0], pts[0], pts[1], pts[4], ex[2], ex[1]])}
              fill="#fff"
              stroke="#555"
              strokeWidth={1.5}
            />
            <polygon
              points={poly([pts[2], ex[3], ex[4], ex[5], pts[5], pts[3]])}
              fill="#fff"
              stroke="#555"
              strokeWidth={1.5}
            />
            <polygon
              points={poly([pts[0], pts[2], pts[3], pts[5], pts[4], pts[1]])}
              fill="#c9c4b6"
              stroke="#8d8878"
            />
            <text
              x={(ex[0].x + pts[0].x) / 2}
              y={(pts[0].y + pts[1].y) / 2}
              textAnchor="middle"
              fontSize={8}
              fill="#555"
            >
              pin
            </text>
            <text
              x={(ex[3].x + pts[2].x) / 2}
              y={(pts[2].y + pts[3].y) / 2}
              textAnchor="middle"
              fontSize={8}
              fill="#555"
            >
              pin
            </text>
            <text
              x={(pts[0].x + pts[2].x) / 2}
              y={(pts[0].y + pts[1].y) / 2}
              textAnchor="middle"
              fontSize={10}
              fill="#555"
            >
              first to last unit: the clicked span; white pins at the ends are
              not
            </text>
          </g>
        )}
        {rects.map((r, i) => (
          <polygon
            key={r.id}
            data-plan={r.id}
            points={poly(rectPx.slice(4 * i, 4 * i + 4))}
            fill={r.fill}
            stroke="#888"
            strokeWidth={0.6}
          />
        ))}
        {!plan && !profile && body.length > 2 && (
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
        {profile &&
          ' The white pins at both ends are not part of the units: do not click them.'}
      </figcaption>
    </figure>
  );
}
