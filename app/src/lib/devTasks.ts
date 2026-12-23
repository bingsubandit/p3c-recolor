// Dev marking tasks (`?dev`): a prepared list of photos for Maia to place or review windows on, no files to find.
// The manifest (data/dev-marking/tasks.json) is written by scripts/render_dev_photos.ts. Each photo is an sRGB JPEG on the
// exact pixel grid the measurement pipeline decodes its DNG to, so a click on the JPEG is a click on the DNG grid.
import {
  blackVDescriptor,
  blackVRescueDescriptor,
  platePrimeDescriptor,
  type ClickScheme,
  type MarkedPoint,
  type PlateDescriptor,
  type Slot,
} from './calibration/v3/clicks';
import { cmykwPlan } from './calibration/v3/synth';
import { t1Descriptor } from './devT1';
import { topsDescriptor } from './devTops';
import type { V3 } from './calibration/v3/types';
import type { Orient } from './devScene';

/** The longest side the DNG decoder is asked for (the black_v scripts and the marker both use it). */
export const DEV_DECODE_MAX_PX = 2400;

export interface DevPhoto {
  /** path under dev/ of the JPEG */
  file: string;
  /** the grid of the JPEG = the decoded DNG's grid */
  width: number;
  height: number;
  bytes: number;
  /** the DNG the JPEG was decoded from, and its SHA-256 (written into exported clicks files as the image hash) */
  source: string;
  sourceSha256: string;
  sourceSize: { width: number; height: number };
}
export interface TaskNote {
  text: string;
  level: 'warn' | 'info';
  at?: number[];
}
/** The example views: how the plan is turned on the screen to match the photo, and a line saying so. */
export type SchematicId =
  | 'front'
  | 'top'
  | 'top-x-up'
  | 'wedge-k-down'
  | 'wedge-k-up'
  | 't1'
  | 't1-portrait';
export const SCHEMATICS: Record<
  SchematicId,
  { orient: Orient; caption: string }
> = {
  front: { orient: 'normal', caption: '' },
  top: { orient: 'normal', caption: '' },
  t1: {
    orient: 'normal',
    caption:
      'Turned as in a landscape photo: the black blocks at the left, the row with the tall column at the bottom. Your photo may be rotated or tilted',
  },
  't1-portrait': {
    orient: 'x-down',
    caption:
      'Turned as in the portrait photo: the black blocks at the top, the tall column at the bottom',
  },
  'top-x-up': {
    orient: 'x-up',
    caption: 'Turned as in the photo: the first unit at the bottom',
  },
  'wedge-k-down': {
    orient: 'normal',
    caption: 'Black half down, cyan end at the left',
  },
  'wedge-k-up': {
    orient: 'rot180',
    caption:
      'Turned half a turn as in the photo: black half up, cyan end at the right',
  },
};
export interface DevTask {
  id: string;
  title: string;
  /** 'V' = print V, 'VF' = print V F re-click (camera above the pin tops), 'A' = plate v3 A' (pieces A, B, C), 'TOPS' = the stage 3B tops print (devTops.ts: every face of a piece clicked twice) */
  plate: 'V' | 'VF' | 'A' | 'T1' | 'TOPS';
  /** plate 'A': the click scheme of the T views of the row pieces (default: the marker's default) */
  clickScheme?: ClickScheme;
  /** list order, lowest first (ties keep the manifest order): T1 primary, other T1, set N priority, set N rest, earlier tasks */
  rank?: number;
  /** short tag shown after the title ("priority", "optional", ...) */
  label?: string;
  /** heading the task is listed under (headings appear in the order of the first listed task) */
  group?: string;
  /** one line: what to do ("Place the 6 corners of the front face of piece B.") */
  goal: string;
  /** what the photo shows (angle, light, orientation): context, not a step */
  photoNote?: string;
  /** the fit corners, one short instruction each, in click order; absent = the plate's own labels */
  corners?: string[];
  /** the check corners (held out of the fit), in click order; absent = the plate's own labels */
  checks?: string[];
  /** callouts; `at` = the 0-based steps they belong to (corners, then checks); absent = the first step */
  notes?: TaskNote[];
  /** which schematic to draw, see SCHEMATICS */
  schematic: SchematicId;
  /** key into photos */
  photo: string;
  view: 'F' | 'T';
  piece: number;
  /** marker slot key (e.g. V1_F) */
  slot: string;
  /** the name of the exported clicks file is `${exportKey}.clicks.json` */
  exportKey: string;
  mode: 'place' | 'review';
  /** review tasks: committed clicks (path under dev/) to preload */
  clicks?: string;
  /** T1: the unit labels of the last step ("tap each shadowed unit"); the answer goes into the export as `shadowed` */
  shadowUnits?: string[];
  /** not shown until switched on (its image is not published yet) */
  staged?: boolean;
}
/** The marker's plate descriptor of a task. */
export function devPlate(task: Pick<DevTask, 'plate' | 'clickScheme'>) {
  if (task.plate === 'T1') return t1Descriptor();
  if (task.plate === 'TOPS')
    return topsDescriptor(undefined, task.clickScheme === 'resection8');
  if (task.plate === 'A')
    return platePrimeDescriptor(cmykwPlan(), task.clickScheme);
  return task.plate === 'VF' ? blackVRescueDescriptor() : blackVDescriptor();
}

export interface DevManifest {
  version: 1;
  decode: {
    maxPx: number;
    decoder: string;
    orientation: string;
    jpeg: { quality: number; colorSpace: string; metadata: string };
    mapping: string;
  };
  photos: Record<string, DevPhoto>;
  tasks: DevTask[];
}

/** A committed black_v clicks entry (data/measurements/black_v/clicks_*.json, one element). */
export interface ReviewClicks {
  key: string;
  clicks: [number, number][];
  checks: [number, number][];
  /** world of each click, when the measurement used its own click set (T); absent for F (the marker's order) */
  worlds?: V3[];
  checkWorlds?: V3[];
}

const near = (a: V3, b: V3) =>
  Math.abs(a[0] - b[0]) < 0.05 &&
  Math.abs(a[1] - b[1]) < 0.05 &&
  Math.abs(a[2] - b[2]) < 0.05;

/**
 * The marker's points (fit targets, then checks) filled from a committed clicks entry. F entries follow the marker's
 * order. T entries use the measurement's own corner set, so each marker corner takes the committed click with the same
 * world position; corners the measurement did not click stay empty for Maia to place.
 */
export function preloadPoints(
  plate: PlateDescriptor,
  slot: Slot,
  rc: ReviewClicks,
): (MarkedPoint | undefined)[] {
  const targets = plate.targets(slot) ?? [];
  const checks = plate.checks(slot);
  const mk = (p: [number, number]): MarkedPoint => ({
    raw: { x: p[0], y: p[1] },
    pt: { x: p[0], y: p[1] },
    status: 'manual',
  });
  if (!rc.worlds) {
    return [
      ...targets.map((_, i) => (rc.clicks[i] ? mk(rc.clicks[i]) : undefined)),
      ...checks.map((_, i) => (rc.checks[i] ? mk(rc.checks[i]) : undefined)),
    ];
  }
  const pool: { w: V3; p: [number, number] }[] = [
    ...rc.worlds.map((w, i) => ({ w, p: rc.clicks[i] })),
    ...(rc.checkWorlds ?? []).map((w, i) => ({ w, p: rc.checks[i] })),
  ];
  const find = (w: V3) => {
    const hit = pool.find((c) => near(c.w, w));
    return hit ? mk(hit.p) : undefined;
  };
  return [...targets.map(find), ...checks.map(find)];
}

/** Where the dev files are served (the site's base path, so GitHub Pages works). */
export const devUrl = (path: string): string =>
  `${import.meta.env.BASE_URL}dev/${path}`;

export async function fetchManifest(): Promise<DevManifest> {
  const r = await fetch(devUrl('tasks.json'));
  if (!r.ok) throw new Error(`tasks.json: HTTP ${r.status}`);
  return (await r.json()) as DevManifest;
}
