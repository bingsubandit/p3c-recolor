// The stage 3B tops marking task on a photo that stays on Maia's device (`?dev`, "Use a photo from this device").
// Nothing here reads or stores image bytes: it only names the slots, parses the expected file names, makes the task
// in memory (same steps, examples and export convention as the tasks of tasks.json) and builds the scorer's manifest
// from a list of photo names and exported clicks files.
import type { DevTask } from './devTasks';
import {
  TOPS_GEOMETRY,
  TOPS_PIECES,
  TOPS_VIEWS,
  parseSlotKey,
  slotKey,
  topsElements,
} from './devTops';
import { RESECTION_SCHEME } from './calibration/tops/topsResection';
import { type ViewId } from './calibration/tops/topsReadout';
import type { ManifestCapture } from './calibration/tops/topsScore';

export const TOPS_CAPTURES = [1, 2, 3];
export const TOPS_MANIFEST_SCHEMA_ID = 's3b-tops-manifest-v1';

export interface TopsSlotChoice {
  key: string;
  piece: number;
  view: ViewId;
  label: string;
}
const VIEW_WORDS: Record<ViewId, string> = {
  overhead: 'from above (flat tops and 20 degree roofs)',
  frontal: 'from the front (the walls)',
  perp45: 'from behind, square to the 45 degree faces',
};
/** Every slot of the frozen geometry (piece x view), in list order. */
export const topsSlotChoices = (): TopsSlotChoice[] =>
  TOPS_PIECES().flatMap((piece) =>
    TOPS_VIEWS.map((view) => ({
      key: slotKey(piece, view),
      piece,
      view,
      label: `Piece ${piece}, ${VIEW_WORDS[view]}`,
    })),
  );

/** `P<piece>_<view>_<n>.dng` (any case of the extension): the slot and capture it names, or null. */
export function parseTopsPhotoName(
  name: string,
): { slot: string; capture: number } | null {
  const m = /^P(\d+)_(overhead|frontal|perp45)_(\d+)\.dng$/i.exec(name);
  if (!m) return null;
  const piece = Number(m[1]),
    capture = Number(m[3]);
  if (!TOPS_PIECES().includes(piece) || !TOPS_CAPTURES.includes(capture))
    return null;
  return { slot: slotKey(piece, m[2] as ViewId), capture };
}

const GOAL: Record<ViewId, string> = {
  overhead: 'every flat top and every 20 degree roof',
  frontal: 'every front wall',
  perp45: 'every 45 degree face',
};
/** The task of one photo made in memory: the same fields as the example task of tasks.json. */
export function localTopsTask(
  slot: string,
  capture: number,
  /** 8 corners once (AMENDMENT4) instead of every corner twice */
  eight = false,
): DevTask {
  const k = parseSlotKey(slot);
  if (!k || !TOPS_PIECES().includes(k.piece))
    throw new Error(`no such tops slot: ${slot}`);
  if (!TOPS_CAPTURES.includes(capture))
    throw new Error(`capture must be one of ${TOPS_CAPTURES.join(', ')}`);
  const n = topsElements(TOPS_GEOMETRY, k.piece).length;
  const base: DevTask = {
    id: `tops-local-${slot}_${capture}`,
    title: `Tops print, piece ${k.piece}, photo ${capture} (${slot}): click every face twice`,
    plate: 'TOPS',
    goal: `Click the 4 corners of ${GOAL[k.view]} of piece ${k.piece} (${n} units and pins), then click them all a second time.`,
    schematic: k.view === 'overhead' ? 'top' : 'front',
    photo: 'local',
    view: k.view === 'overhead' ? 'T' : 'F',
    piece: k.piece,
    slot,
    exportKey: `tops_${slot}_${capture}`,
    mode: 'place',
    group: 'Tops print (stage 3B)',
  };
  if (!eight) return base;
  return {
    ...base,
    id: `tops-local8-${slot}_${capture}`,
    title: `Tops print, piece ${k.piece}, photo ${capture} (${slot}): click 8 corners`,
    goal: `Click 8 corners of piece ${k.piece}, one after the other. The drawing shows which one is next.`,
    clickScheme: RESECTION_SCHEME,
    // a second name: both files of a photo are kept when it is then marked in full
    exportKey: `${base.exportKey}_8corners`,
  };
}

export const VIEW_OF_SLOT = (slot: string): ViewId | null =>
  parseSlotKey(slot)?.view ?? null;

// ---- the scorer's manifest -------------------------------------------------------------------------------------

export interface LocalClicksInfo {
  /** file name of the exported clicks file */
  file: string;
  slot: string;
  imageName: string;
  imageSha256: string;
  scheme?: string;
  overlayConfirmed?: boolean;
}
export interface LocalPhotoInfo {
  /** file name of the DNG */
  file: string;
  sha256: string;
}
export interface BuiltManifest {
  manifest: {
    schema: typeof TOPS_MANIFEST_SCHEMA_ID;
    captures: ManifestCapture[];
  };
  problems: string[];
}

/**
 * One capture per photo: its clicks files are those exported on that photo (image name and hash), its view comes from
 * the clicks' slot, its capture number from the file name. Photos with no clicks and clicks with no photo are
 * problems (listed, not silently dropped). A photo with clicks of two pieces gets both files.
 */
export function buildTopsManifest(
  photos: LocalPhotoInfo[],
  clicks: LocalClicksInfo[],
): BuiltManifest {
  const problems: string[] = [];
  const captures: ManifestCapture[] = [];
  const used = new Set<string>();
  for (const p of [...photos].sort((a, b) => a.file.localeCompare(b.file))) {
    const name = parseTopsPhotoName(p.file);
    const mine = clicks.filter((c) => c.imageName === p.file);
    if (!name) {
      problems.push(
        `${p.file}: not named P<piece>_<overhead|frontal|perp45>_<n>.dng`,
      );
      continue;
    }
    if (!mine.length) {
      problems.push(`${p.file}: no exported clicks file for this photo`);
      continue;
    }
    const good = mine.filter((c) => {
      used.add(c.file);
      if (c.imageSha256 !== p.sha256) {
        problems.push(
          `${c.file}: made on another file of the same name (hash differs from ${p.file})`,
        );
        return false;
      }
      if (VIEW_OF_SLOT(c.slot) !== VIEW_OF_SLOT(name.slot)) {
        problems.push(`${c.file}: slot ${c.slot} is not a view of ${p.file}`);
        return false;
      }
      return true;
    });
    if (!good.length) continue;
    // AMENDMENT4: a full marking of a slot replaces its 8-corner file
    const eight = (c: LocalClicksInfo) => c.scheme === RESECTION_SCHEME;
    const full = new Set(good.filter((c) => !eight(c)).map((c) => c.slot));
    const use = good.filter((c) => !eight(c) || !full.has(c.slot));
    if (use.some(eight) && !use.every(eight)) {
      problems.push(
        `${p.file}: one piece marked in full and another with 8 corners`,
      );
      continue;
    }
    const rejected = use.find((c) => eight(c) && c.overlayConfirmed !== true);
    if (rejected) {
      problems.push(
        `${rejected.file}: the 8 corners were not accepted; mark this photo in full`,
      );
      continue;
    }
    captures.push({
      photo: p.file,
      clicks: use.length === 1 ? use[0].file : use.map((c) => c.file),
      view: VIEW_OF_SLOT(name.slot) as ViewId,
      capture: name.capture,
    });
  }
  for (const c of clicks)
    if (!used.has(c.file))
      problems.push(`${c.file}: no photo ${c.imageName} in the folder`);
  // each (view, piece, capture) is one repositioning of the camera (the scorer's rule): no two photos claim the same
  const seen = new Map<string, string>();
  for (const c of captures) {
    const key = `${c.view}/${parseTopsPhotoName(c.photo)?.slot.split('_')[0]}#${c.capture}`;
    if (seen.has(key))
      problems.push(`${c.photo}: same view and capture as ${seen.get(key)}`);
    seen.set(key, c.photo);
  }
  return {
    manifest: { schema: TOPS_MANIFEST_SCHEMA_ID, captures },
    problems,
  };
}
