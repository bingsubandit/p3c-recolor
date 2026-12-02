import type { ExportFn, LoadFn, LoadedModel } from './types';
import { makeStubModel } from './stubModel';

// Picks up the real 3mf loader/exporter automatically when src/lib/threemf/{load,export}.ts exist
// (resolved at build time via import.meta.glob; absent files simply yield empty results).
// TODO: once the threemf modules are in, replace this with plain static imports:
//   import { load } from './threemf/load'; import { exportP3C } from './threemf/export'
const loadMods = import.meta.glob<{ load: LoadFn }>('./threemf/load.ts', {
  eager: true,
});
const exportMods = import.meta.glob<{ exportP3C: ExportFn }>(
  './threemf/export.ts',
  { eager: true },
);

const realLoad: LoadFn | undefined = Object.values(loadMods)[0]?.load;
const realExport: ExportFn | undefined =
  Object.values(exportMods)[0]?.exportP3C;

export const usingStub = !realLoad || !realExport;

export const load: LoadFn = async (bytes): Promise<LoadedModel> => {
  if (realLoad) return realLoad(bytes);
  return makeStubModel();
};

export const exportP3C: ExportFn = async (model, assignments, ctx) => {
  if (realExport) return realExport(model, assignments, ctx);
  throw new Error('3mf exporter not available yet (stub mode).');
};

export {
  isSupportedName,
  isTexturedName,
  extOf,
  loadSource,
  convertSource,
  DEFAULT_CONVERT,
} from './textured';
export type { InputFile, SourceMesh } from './textured';
