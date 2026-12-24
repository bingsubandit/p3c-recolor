// One photo of the flat top print marked automatically (READOUT-FREEZE.md, AMENDMENT2): the click file in the marking
// page's own format, the pass/fail of the orientation check and of the geometry guard, and the lines of the overlay.
// Positions and pass/fail only leave this module: no value of the photo.
import {
  FLAT_PLATE,
  FLAT_SLOT_DESC,
  flatCheck,
  flatNumbering,
} from '../../devFlat';
import { project, type Corners } from '../cardMeasure';
import { containmentZ } from '../guards';
import type { ImageLike, Pt } from '../measure';
import type { LensWarp } from '../raw/lens';
import { buildClicksFile } from '../v3/clicks';
import { autoMark } from './flatAutoMark';
import {
  FLAT_LAYOUT as L,
  cellPatches,
  checkOrientation,
  flatClickWorlds,
  flatPatches,
  narrowWindows,
  patchFit,
  plateFit,
  roundsOf,
  toPlate,
  type Patch,
} from './flatReadout';
import {
  amendWindow,
  clickSigma,
  windowCornerU,
  windowQuad,
  type FaceClicks,
} from './topsReadout';

export const AUTO_METHOD = {
  name: 'outer strip edges, two split-half line fits (flatAutoMark.ts)',
  rule: 'READOUT-FREEZE.md AMENDMENT2',
};

/** The window outlines as the readout would place them (AMENDMENT1 inset); `ok` false when none has area left. */
export function windowOutlines(
  clicks: FaceClicks,
): { quad: Pt[]; ok: boolean }[] {
  const plate = plateFit(L, clicks)!;
  const z = containmentZ(flatPatches(L).length);
  const narrow = new Set(narrowWindows(clicks));
  return [...flatPatches(L), ...cellPatches(L)].map((p: Patch) => {
    const f = patchFit(plate, p);
    const { u0, v0 } = p.face;
    const w = amendWindow(
      f,
      p.window,
      (q) =>
        windowCornerU(
          plate,
          { ...q, u0: q.u0 + u0, u1: q.u1 + u0, v0: q.v0 + v0, v1: q.v1 + v0 },
          clicks,
        ),
      z,
    );
    return { quad: windowQuad(f, w ?? p.window), ok: !!w && !narrow.has(p.id) };
  });
}

export function plateOutline(clicks: FaceClicks): Pt[] {
  const plate = plateFit(L, clicks)!;
  const [w, h] = L.size;
  return [
    [0, h],
    [w, h],
    [w, 0],
    [0, 0],
  ].map(([x, y]) => project(plate.H, ...toPlate(L, x, y)));
}

export function markFlatPhoto(
  image: ImageLike,
  lens: LensWarp | undefined,
  photo: { name: string; sha256: string },
  version: string,
  /** true only once someone who has seen no reading has checked the overlay */
  overlayConfirmed: boolean,
) {
  const mark = autoMark(image, lens);
  // AMENDMENT1: the one cyclic numbering that passes the orientation check
  const shift = flatNumbering(image, mark.rounds[0]);
  const turn = (r: Pt[]) => [0, 1, 2, 3].map((i) => r[(i + (shift ?? 0)) % 4]);
  const points = [...turn(mark.rounds[0]), ...turn(mark.rounds[1])];
  const clicks = roundsOf(points);
  const file = {
    ...buildClicksFile({
      appVersion: version,
      plate: FLAT_PLATE.name,
      slot: FLAT_SLOT_DESC,
      image: { ...photo, width: image.width, height: image.height },
      targets: flatClickWorlds(),
      points: points.map((p) => ({ raw: p, pt: p, status: 'manual' as const })),
      checkWorlds: [],
      checks: [],
      camera: null,
      exclusions: [],
      overlayConfirmed,
      renumbered: shift ?? 0,
    }),
    method: { ...AUTO_METHOD, edgePoints: mark.edges },
  };
  const differences = clicks.first.map((p, i) =>
    Math.hypot(p.x - clicks.repeat[i].x, p.y - clicks.repeat[i].y),
  );
  return {
    file,
    clicks: clicks as { first: Corners; repeat: Corners },
    report: {
      photo: photo.name,
      edgePoints: mark.edges,
      roundDifferencePx: differences.map((d) => +d.toFixed(3)),
      sigmaMeanPx: +clickSigma(clicks).sigmaMean.toFixed(3),
      oneNumberingPasses: shift !== null,
      orientation: checkOrientation(image, clicks).pass,
      narrowWindows: narrowWindows(clicks),
    },
    outlines: flatCheck(image, points)!.outlines,
  };
}
