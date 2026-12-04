import { getActiveBed } from '../printers';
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

/** Centre of the active printer's usable bed (mm); the P3C's 128, 128 when no model is set. */
export function bedCenter(): [number, number] {
  return getActiveBed().center;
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
