// Measures photos of plate v3 geometry A' with the app's own pipeline (measureV3, pair path) from corner clicks.
// Input CLICKS=<json [{key,file,view:'F'|'T',piece,clicks:[[x,y]*6],paper?:[[x,y]*4]}]> (px in the decoded, upright image
// of readDngFile(file, 2400)), OUT=<dir>. Per entry writes OUT/<key>.json: camera fit, readings (n set to 0 for readings
// that fail the registered readability gate: < 30 px or a pixel centre < 2 px inside its own part), paper-strip cells,
// the projected boxes (for overlays) and the quality issues. No scoring and no model here.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  parseClicksFile,
  toMeasureEntry,
} from '../src/lib/calibration/v3/clicks';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { clickTargets, layoutBoxes } from '../src/lib/calibration/v3/layout';
import {
  fitCamera,
  project,
  projectQuad,
} from '../src/lib/calibration/v3/camera';
import { qualityV3 } from '../src/lib/calibration/v3/quality';
import { statOf } from '../src/lib/calibration/v3/sample';
import { readPaperStrip } from '../src/lib/calibration/v3/paper';
import { quadPixels } from '../src/lib/calibration/v3/sample';
import { coreHalves, pinPlace } from '../src/lib/calibration/v3/pins';
import { wedgeY0 } from '../src/lib/calibration/v3/wedge';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import type { FeatureBox, V3, V3Photo } from '../src/lib/calibration/v3/types';

type Quad = [V3, V3, V3, V3];
const plan = cmykwPlan();
const g = plan.geometry;
const vert = (
  x0: number,
  x1: number,
  y: number,
  z0: number,
  z1: number,
): Quad => [
  [x0, y, z0],
  [x1, y, z0],
  [x1, y, z1],
  [x0, y, z1],
];
const flat = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
): Quad => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];
const roof = (x0: number, x1: number, y: number): Quad => [
  [x0, y, g.zRF],
  [x1, y, g.zRF],
  [x1, y + 4, g.zTop],
  [x0, y + 4, g.zTop],
];

/** The whole part (face) a window belongs to, as a 3D quad (the registered "own part"). */
function partOf(f: FeatureBox & { id: string }): Quad {
  const k = f.unit ?? 0;
  const isPin = f.feature.startsWith('pin');
  const pl = isPin ? pinPlace(plan, k) : undefined;
  const u = isPin ? undefined : plan.units[k];
  const x0 = pl ? pl.x0 : u!.x0;
  const x1 = pl ? pl.x0 + pl.w : u!.x0 + g.uw;
  const y = pl ? pl.y0 : u!.y0;
  switch (f.feature) {
    case 'wall':
    case 'pinMid':
      return vert(x0, x1, y, g.zW1, g.zRF);
    case 'pinLow':
      return vert(x0, x1, y, g.zK0, g.zK1);
    case 'skinK':
    case 'skinW': {
      const h = coreHalves(plan, k);
      const [a, b] = f.feature === 'skinK' ? h.K : h.W;
      return vert(a, b, y, g.zK0, g.zK1);
    }
    case 'roofF':
    case 'roofT':
    case 'pinRoofF':
    case 'pinRoofT':
      return roof(x0, x1, y);
    case 'top':
    case 'pinTop':
      return flat(x0, x1, y + 4, y + g.ud, g.zTop);
    case 'wedgeK':
    case 'wedgeW': {
      const grp = plan.wedge[f.group!];
      const y0 = wedgeY0(plan, grp.row);
      const edge = y0 + g.sd / 2;
      const a = grp.x0 + f.tile! * g.tile;
      const z = g.sbase + grp.tiles[f.tile!];
      return f.feature === 'wedgeK'
        ? flat(a, a + g.tile, y0, edge, z)
        : flat(a, a + g.tile, edge, y0 + g.sd, z);
    }
    default:
      throw new Error('no part for ' + f.feature);
  }
}

/** Distance (px) of a point inside a convex quad to its nearest edge (negative outside). */
function inset(q: { x: number; y: number }[], px: number, py: number): number {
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

it('measure', async () => {
  type Entry = {
    key: string;
    file: string;
    view: 'F' | 'T';
    piece: number;
    clicks: [number, number][];
    paper?: [number, number][];
    exclusions?: { id: string; reason: string; text?: string }[];
  };
  // an entry is the old click record, or {clicksFile, file?}: a clicks JSON exported by the app's v3 photo marker
  // (lib/calibration/v3/clicks.ts: points, exclusions); `file` overrides the image path (the JSON holds the name)
  const entries = (
    JSON.parse(readFileSync(process.env.CLICKS!, 'utf8')) as (
      Entry | { clicksFile: string; file?: string; key?: string }
    )[]
  ).map((e): Entry => {
    if (!('clicksFile' in e)) return e;
    const f = parseClicksFile(readFileSync(e.clicksFile, 'utf8'));
    return { ...toMeasureEntry(f, e.file), key: e.key ?? f.slot } as Entry;
  });
  const out = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(out, { recursive: true });
  const cache = new Map<string, Awaited<ReturnType<typeof readDngFile>>>();
  for (const e of entries) {
    let dec = cache.get(e.file);
    if (!dec) {
      cache.clear();
      dec = await readDngFile(
        new Blob([
          new Uint8Array(
            readFileSync(
              e.file.startsWith('/')
                ? e.file
                : join(process.env.ROOT ?? '..', e.file),
            ),
          ),
        ]),
        2400,
      );
      cache.set(e.file, dec);
    }
    const image = dec.image;
    const targets = clickTargets(plan, e.view, e.piece);
    const photo: V3Photo = {
      id: e.view,
      piece: e.piece,
      image,
      raw: true,
      clicks: e.clicks.map((c, i) => ({
        px: { x: c[0], y: c[1] },
        world: targets[i],
      })),
    };
    // measureV3's body (v3/measure.ts), with the principal point either the image centre (the app's default) or the
    // centre of the active sensor area (CAMERA=active: the decoder keeps the masked sensor border, 1512x2016 of 1512x2112)
    const principal =
      process.env.CAMERA === 'active'
        ? {
            x: e.view === 'T' ? image.width / 2 : 1008,
            y: e.view === 'T' ? 1008 : image.height / 2,
          }
        : { x: image.width / 2, y: image.height / 2 };
    const camera = fitCamera(photo.clicks, { principal });
    const feats = layoutBoxes(plan, photo.id, camera, photo.piece);
    const rd = feats.map((f) => {
      const s = statOf(
        quadPixels(image, projectQuad(camera, f.corners3d)),
        f.stat,
        true,
      );
      return {
        id: f.id,
        lin: s.lin,
        n: s.n,
        clipFrac: s.clipFrac,
        crushFrac: s.crushFrac,
        spread: s.spread,
      };
    });
    const m = {
      piece: photo.piece,
      camera,
      readings: rd,
      features: feats,
      issues: qualityV3(plan, photo, camera, feats, rd),
      raw: true as const,
    };
    const gate: { id: string; reason: string }[] = [];
    const readings = m.readings.map((r, i) => {
      const f = feats[i];
      const win = projectQuad(m.camera, f.corners3d);
      const part = projectQuad(m.camera, partOf(f));
      const px = quadPixels(image, win);
      let minIn = Infinity;
      // pixel centres of the window: re-enumerate the pixels' centres inside the window quad
      const xs = win.map((p) => p.x),
        ys = win.map((p) => p.y);
      for (
        let y = Math.floor(Math.min(...ys));
        y <= Math.ceil(Math.max(...ys));
        y++
      )
        for (
          let x = Math.floor(Math.min(...xs));
          x <= Math.ceil(Math.max(...xs));
          x++
        )
          if (inset(win, x + 0.5, y + 0.5) >= 0)
            minIn = Math.min(minIn, inset(part, x + 0.5, y + 0.5));
      const ex = e.exclusions?.find((x) => x.id === r.id);
      const why = ex
        ? `excluded: ${ex.reason}${ex.text ? ` (${ex.text})` : ''}`
        : px.n < 30
          ? `${px.n} px`
          : minIn < 2
            ? `pixel ${minIn.toFixed(1)} px inside its part`
            : '';
      if (why) gate.push({ id: r.id, reason: why });
      return why
        ? { ...r, n: 0, nRaw: r.n, gate: why }
        : {
            ...r,
            minInsetPx: Number.isFinite(minIn) ? +minIn.toFixed(1) : null,
          };
    });
    const paper = e.paper
      ? readPaperStrip(
          image,
          { quad: e.paper.map(([x, y]) => ({ x, y })) as never },
          m.camera,
        )
      : undefined;
    const proj = (q: V3[]) =>
      projectQuad(m.camera, q).map((p) => [+p.x.toFixed(1), +p.y.toFixed(1)]);
    writeFileSync(
      join(out, e.key + '.json'),
      JSON.stringify({
        key: e.key,
        file: e.file,
        view: e.view,
        piece: e.piece,
        clicks: e.clicks,
        rmsPx: (m.camera as { rmsPx: number }).rmsPx,
        camera: m.camera,
        readings,
        gate,
        exclusions: e.exclusions ?? [],
        issues: m.issues,
        paper,
        features: feats,
        overlay: feats.map((f) => ({
          id: f.id,
          win: proj(f.corners3d),
          part: proj(partOf(f)),
        })),
        clickReproj: targets.map((t) => {
          const p = project(m.camera, t);
          return [+p.x.toFixed(1), +p.y.toFixed(1)];
        }),
        size: [image.width, image.height],
      }),
    );
    console.log(
      'MEASURED',
      e.key,
      'rmsPx',
      (m.camera as { rmsPx: number }).rmsPx.toFixed(2),
      'gate',
      gate.length,
      'issues',
      m.issues.length,
    );
  }
}, 21_600_000);
