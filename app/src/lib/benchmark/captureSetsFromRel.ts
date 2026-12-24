// The job-1 capture sets, read straight from the photo-session intake's `rel.json` (photoSessionFolder.ts, stage 2
// step S7). The intake writes one combined capture per (session, condition) in `captures` (per cell: rel and its
// standard error, the photos with sha256) and, per usable session, `captureSets`: the normal photos, which are the
// k = 4 independent capture sets of 2B (preregistration, "The normal captures serve 2B"). This converter joins the
// two, so no hand step sits between the intake and the calibrations: a set's readings are the cells of that
// session's `normal` capture, and the photo names and sha256 values go on to the calibration outputs.
// Pure (text in, object out). Opens no photo.
import type { RGB } from '../color';
import type { CardReading } from './calibratedArm';

export const REL_SCHEMA_ID = 'photo-session-rel-v1';

export interface CapturePhoto {
  name: string;
  sha256: string;
}
export interface Job1CaptureSet {
  id: string;
  photos: CapturePhoto[];
  /** the reference-relative readings of the set's normal capture, plan nub index = cell number - 1 */
  readings: CardReading[];
}

interface RelFile {
  schema?: string;
  captures?: {
    session: number;
    condition: string;
    photos: { name: string; sha256: string; status: string }[];
    cells: { regionId: string; rel: RGB; relSe: RGB }[];
  }[];
  captureSets?: { id: string; photos: { name: string; sha256: string }[] }[];
}

/** The capture sets of an intake `rel.json`, in the file's order. Throws on any inconsistency (nothing is repaired). */
export function captureSetsFromRel(relText: string): Job1CaptureSet[] {
  const rel = JSON.parse(relText) as RelFile;
  if (rel.schema !== REL_SCHEMA_ID)
    throw new Error(
      `not an intake rel.json: schema ${String(rel.schema)}, expected ${REL_SCHEMA_ID}`,
    );
  if (!rel.captureSets?.length || !rel.captures)
    throw new Error('rel.json has no captureSets or no captures');
  const ids = rel.captureSets.map((s) => s.id);
  if (new Set(ids).size !== ids.length)
    throw new Error(`duplicate capture set ids: ${ids.join(', ')}`);
  return rel.captureSets.map((set) => {
    const m = /^session(\d+)$/.exec(set.id);
    if (!m) throw new Error(`capture set id ${set.id} is not session<N>`);
    const session = Number(m[1]);
    const cap = rel.captures!.find(
      (c) => c.session === session && c.condition === 'normal',
    );
    if (!cap)
      throw new Error(`${set.id}: no normal capture of session ${session}`);
    for (const p of set.photos) {
      const q = cap.photos.find((x) => x.name === p.name);
      if (!q || q.sha256 !== p.sha256 || !/^[0-9a-f]{64}$/.test(p.sha256))
        throw new Error(
          `${set.id}: photo ${p.name} is not in the normal capture with the same sha256`,
        );
    }
    const readings: CardReading[] = [];
    for (const c of cap.cells) {
      const n = /^cell(\d+)$/.exec(c.regionId);
      if (!n) continue;
      readings.push({
        index: Number(n[1]) - 1,
        rel: c.rel,
        relSe: c.relSe,
        // the photos the frozen centre was taken over: the capture's accepted ones, never a refused one
        photos: set.photos
          .map((p) => p.name)
          .filter(
            (name) =>
              !cap.photos
                .find((x) => x.name === name)
                ?.status.startsWith('refused'),
          ),
      });
    }
    readings.sort((a, b) => a.index - b.index);
    if (!readings.length) throw new Error(`${set.id}: no readable cell`);
    return {
      id: set.id,
      photos: set.photos.map((p) => ({ name: p.name, sha256: p.sha256 })),
      readings,
    };
  });
}
