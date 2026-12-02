import template from '../../assets/p3c_project_settings.json';
import type { LoadedModel } from '../types';
import { convertToPainted } from './paintMesh';
import type { Palette } from './palette';
import { readTexturedFiles, type InputFile } from './read';
import {
  DEFAULT_CONVERT,
  type ConvertOptions,
  type ConvertResult,
  type SourceMesh,
} from './types';

export { isTexturedName, isSupportedName, extOf, type InputFile } from './read';
export { DEFAULT_CONVERT, type ConvertOptions, type SourceMesh } from './types';

/** Center of printable_area in the P3C template (mm). */
export function bedCenter(): [number, number] {
  const pts = (
    (template as unknown as { printable_area: string[] }).printable_area ?? []
  ).map((s) => s.split('x').map(Number));
  if (!pts.length) return [128, 128];
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  return [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}

export const loadSource = (files: InputFile[]): Promise<SourceMesh> =>
  readTexturedFiles(files);

export interface UserParams {
  sizeMm: number;
  paletteSize: number;
  upAxis?: 'y' | 'z';
}

export function convertSource(
  src: SourceMesh,
  p: UserParams,
  extra?: Partial<ConvertOptions>,
): { model: LoadedModel; stats: ConvertResult['stats']; palette: Palette } {
  return convertToPainted(src, {
    ...DEFAULT_CONVERT,
    sizeMm: p.sizeMm,
    paletteSize: p.paletteSize,
    upAxis: p.upAxis ?? src.upAxis,
    bedCenter: bedCenter(),
    ...extra,
  });
}
