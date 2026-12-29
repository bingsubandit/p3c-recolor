// Print V measurement procedure (frozen before the V2 photos are read): measures the windows of one V photo with the
// app's own pipeline (RAW decode at 2400 px, pinhole camera fitted from the six corner clicks of clicks.ts vTargets,
// principal point at the image centre, statistic of each window from windows.json: median or p30, per channel, linear).
// Clicks: the six corners of clicks.ts vTargets, or `worlds`/`checkWorlds` (plate mm) for other registered corners (the T
//        frames of V1 use the corners of the white tops at the two black pins, which are crisp; see data/measurements/README.md).
// Input  CLICKS=<json [{key, file, view:'F'|'T', piece, clicks:[[x,y]*6], checks:[[x,y]*2]}]> (px in the decoded,
//        upright image of readDngFile(file, 2400)), WINDOWS (default ../project/test-prints/black-V/windows.json),
//        ROOT (repo root, default ..), OUT=<dir>, PIECE_ONLY (default: the entry's piece only; windows of other pieces
//        are never read).
// Per entry writes OUT/<key>.json: camera rms, check-corner errors, per window {lin, n, clipFrac, crushFrac, spread,
// quad (luminance of the four quadrant medians: 2 x 2 split of the window in its own plane), minInsetPx, gate}.
// Gate (as plate_a_measure, registered): fewer than 30 px, or a pixel centre less than 2 px inside its own part.
// No model, no scoring, no fit.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { readDngFile } from '../src/lib/calibration/raw/file';
import {
  fitCamera,
  project,
  projectQuad,
} from '../src/lib/calibration/v3/camera';
import { quadPixels, statOf } from '../src/lib/calibration/v3/sample';
import { vTargets, vChecks } from '../src/lib/calibration/v3/clicks';
import { planBlackV } from '../src/lib/calibration/blackV/plan';
import type { V3 } from '../src/lib/calibration/v3/types';

type P2 = { x: number; y: number };
type Quad = [V3, V3, V3, V3];
interface Win {
  id: string;
  piece: number;
  photo: 'F' | 'T';
  feature: string;
  stat: 'median' | 'p30';
  corners3dMm: Quad;
}

function inset(q: P2[], px: number, py: number): number {
  const area = q.reduce(
    (s, p, i) => s + (p.x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * p.y),
    0,
  );
  const sgn = area >= 0 ? 1 : -1;
  let m = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    m = Math.min(
      m,
      (sgn * ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x))) / len,
    );
  }
  return m;
}

/** The whole part a window sits on, as a 3D quad: a pin's full outline, a skin column (6 mm, K z 1-6 or W z 6-11), a tile (its 6 mm x 12 mm top). */
function partOf(w: Win, pinW: number): Quad {
  const c = w.corners3dMm;
  const xs = c.map((p) => p[0]),
    zs = c.map((p) => p[2]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = c[0][1];
  if (w.feature === 'pin') {
    const hw = pinW / 2;
    return [
      [cx - hw, y, 1],
      [cx + hw, y, 1],
      [cx + hw, y, 11],
      [cx - hw, y, 11],
    ];
  }
  if (w.feature === 'skin') {
    const [z0, z1] = zs[0] < 6 ? [1, 6] : [6, 11];
    return [
      [cx - 3, y, z0],
      [cx + 3, y, z0],
      [cx + 3, y, z1],
      [cx - 3, y, z1],
    ];
  }
  // tile or bare column: 6 mm wide, the window's y extent plus the strip depth halves
  const ys = c.map((p) => p[1]);
  const y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  return [
    [cx - 3, y0 - 0.2, zs[0]],
    [cx + 3, y0 - 0.2, zs[0]],
    [cx + 3, y1 + 0.2, zs[0]],
    [cx - 3, y1 + 0.2, zs[0]],
  ];
}

it('measure V photos', async () => {
  const root = process.env.ROOT ?? '..';
  const wins = JSON.parse(
    readFileSync(
      process.env.WINDOWS ??
        join(root, 'project/test-prints/black-V/windows.json'),
      'utf8',
    ),
  ) as Win[];
  const plan = planBlackV();
  const entries = JSON.parse(readFileSync(process.env.CLICKS!, 'utf8')) as {
    key: string;
    file: string;
    view: 'F' | 'T';
    piece: number;
    clicks: [number, number][];
    checks: [number, number][];
    /** optional registered plate points of the clicks and checks (default vTargets, vChecks) */
    worlds?: V3[];
    checkWorlds?: V3[];
  }[];
  const out = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(out, { recursive: true });
  for (const e of entries) {
    const dec = await readDngFile(
      new Blob([
        new Uint8Array(
          readFileSync(e.file.startsWith('/') ? e.file : join(root, e.file)),
        ),
      ]),
      2400,
    );
    const image = dec.image;
    const targets = e.worlds ?? vTargets(plan, e.view, e.piece);
    const camera = fitCamera(
      e.clicks.map((c, i) => ({ px: { x: c[0], y: c[1] }, world: targets[i] })),
      { principal: { x: image.width / 2, y: image.height / 2 } },
    );
    const checkErr = (e.checkWorlds ?? vChecks(plan, e.view, e.piece)).map(
      (w, i) => {
        const p = project(camera, w);
        return Math.hypot(p.x - e.checks[i][0], p.y - e.checks[i][1]);
      },
    );
    const pinW = (win: Win) => {
      const cx = (win.corners3dMm[0][0] + win.corners3dMm[1][0]) / 2;
      return plan.pins.find((p) => cx > p.x0 && cx < p.x0 + p.w)?.w ?? 6;
    };
    const readings: Record<string, unknown> = {};
    for (const w of wins.filter(
      (x) => x.piece === e.piece && x.photo === e.view,
    )) {
      const win = projectQuad(camera, w.corners3dMm);
      const part = projectQuad(camera, partOf(w, pinW(w)));
      const px = quadPixels(image, win, true);
      const st = statOf(px, w.stat, true);
      let minIn = Infinity;
      const pos = px.pos!;
      for (let i = 0; i < px.n; i++)
        minIn = Math.min(minIn, inset(part, pos[2 * i], pos[2 * i + 1]));
      // 2 x 2 quadrants of the window (split of the window's own quad at its centre), luminance of the median pixel
      const cx = win.reduce((s, p) => s + p.x, 0) / 4;
      const cy = win.reduce((s, p) => s + p.y, 0) / 4;
      const quad: number[] = [];
      for (const qy of [0, 1])
        for (const qx of [0, 1]) {
          const ls: number[] = [];
          for (let i = 0; i < px.n; i++)
            if (
              (pos[2 * i] >= cx ? 1 : 0) === qx &&
              (pos[2 * i + 1] >= cy ? 1 : 0) === qy
            ) {
              const r = px.rgb;
              ls.push(
                0.2126 * r[3 * i] +
                  0.7152 * r[3 * i + 1] +
                  0.0722 * r[3 * i + 2],
              );
            }
          ls.sort((a, b) => a - b);
          quad.push(ls.length ? ls[Math.floor(ls.length / 2)] : NaN);
        }
      const gate =
        px.n < 30
          ? `${px.n} px`
          : minIn < 2
            ? `pixel ${minIn.toFixed(1)} px inside its part`
            : '';
      readings[w.id] = {
        lin: st.lin,
        n: px.n,
        clipFrac: st.clipFrac,
        crushFrac: st.crushFrac,
        spread: st.spread,
        quad,
        minInsetPx: Number.isFinite(minIn) ? +minIn.toFixed(1) : null,
        gate,
        win: win.map((p) => [+p.x.toFixed(1), +p.y.toFixed(1)]),
      };
    }
    writeFileSync(
      join(out, e.key + '.json'),
      JSON.stringify({
        key: e.key,
        file: e.file,
        view: e.view,
        piece: e.piece,
        clicks: e.clicks,
        checks: e.checks,
        rmsPx: (camera as { rmsPx: number }).rmsPx,
        checkErrPx: checkErr,
        size: [image.width, image.height],
        readings,
      }),
    );
    console.log(
      'MEASURED',
      e.key,
      'rmsPx',
      (camera as { rmsPx: number }).rmsPx.toFixed(2),
      'checkErrPx',
      checkErr.map((x) => x.toFixed(1)).join(','),
    );
  }
}, 600_000);
