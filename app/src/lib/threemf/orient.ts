// Write the print orientation (lib/orientation.ts) into a 3MF: every build item's transform becomes
// `item . T` (3MF row-vector convention: the item's own transform first, then the orientation), so a mirrored
// item, a rotated item and a component tree keep their meaning and Bambu Studio opens the model as oriented.
import type JSZip from 'jszip';
import { mulT } from './load';

const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

const fmt = (v: number): string => String(+v.toPrecision(10));

/** Rewrite the items of the root model's build in `text`; returns the text unchanged for the identity. */
export function orientBuildItems(text: string, t: readonly number[]): string {
  if (t.length !== 12 || t.every((v, i) => v === IDENT[i])) return text;
  return text.replace(/<build\b[\s\S]*?<\/build>/, (build) =>
    build.replace(/<item\b[^>]*>/g, (tag) => {
      const m = /\stransform\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag);
      const old = m ? (m[1] ?? m[2]).trim().split(/\s+/).map(Number) : IDENT;
      const base =
        old.length === 12 && old.every(Number.isFinite) ? old : IDENT;
      const attr = ` transform="${mulT(base, [...t]).map(fmt).join(' ')}"`;
      return m
        ? tag.replace(m[0], attr)
        : tag.replace(/\s*\/?>$/, (end) => attr + end);
    }),
  );
}

/** Apply the orientation to the root model file of `zip` (in place). */
export async function applyOrientation(
  zip: JSZip,
  t: readonly number[] | undefined,
): Promise<void> {
  if (!t) return;
  const f = zip.file('3D/3dmodel.model');
  if (!f) return;
  const text = await f.async('string');
  const out = orientBuildItems(text, t);
  if (out !== text) zip.file('3D/3dmodel.model', out);
}
