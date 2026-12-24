import type { ExportFn, LoadFn } from './types';
import { load as realLoad } from './threemf/load';
import { exportP3C as realExport } from './threemf/export';

export const load: LoadFn = realLoad;
export const exportP3C: ExportFn = realExport;

export {
  isSupportedName,
  isTexturedName,
  extOf,
  loadSource,
  convertSource,
  DEFAULT_CONVERT,
} from './textured';
export type { InputFile, SourceMesh } from './textured';
