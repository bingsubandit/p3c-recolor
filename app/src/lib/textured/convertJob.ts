// A conversion as plain data, so that a worker can run it. The only thing of the page's state the conversion
// reads is the list of candidate recipes of the colour table in effect (with its black rules, corrections and
// white level already applied); the job carries it, and the mapping mode.
import { candidateRecipes } from '../optimizer';
import {
  getMappingMode,
  setCandidateSource,
  type MappingMode,
} from '../onestep/solve';
import { convertToPainted } from './paintMesh';
import { DEFAULT_CONVERT, type ConvertResult, type SourceMesh } from './types';
import type { UserParams } from './index';
import type { LoadedModel } from '../types';

export interface ConvertJob {
  src: SourceMesh;
  params: UserParams;
  mappingMode: MappingMode;
  bedCenter: [number, number];
  candidates: ReturnType<typeof candidateRecipes>;
}

export interface Converted {
  model: LoadedModel;
  stats: ConvertResult['stats'];
}

/** Everything of a conversion job but the source mesh, as of now. */
export const convertSettings = (
  params: UserParams,
  mappingMode: MappingMode | undefined,
  bedCenter: [number, number],
): Omit<ConvertJob, 'src'> => ({
  params,
  mappingMode: mappingMode ?? getMappingMode(),
  bedCenter,
  candidates: candidateRecipes(),
});

export const convertJob = (
  src: SourceMesh,
  params: UserParams,
  mappingMode: MappingMode | undefined,
  bedCenter: [number, number],
): ConvertJob => ({ src, ...convertSettings(params, mappingMode, bedCenter) });

/** The same conversion as `convertSource`, from the job alone. */
export function runConvertJob(job: ConvertJob): Converted {
  setCandidateSource(() => job.candidates);
  try {
    const { model, stats } = convertToPainted(job.src, {
      ...DEFAULT_CONVERT,
      sizeMm: job.params.sizeMm,
      paletteSize: job.params.paletteSize,
      upAxis: job.params.upAxis ?? job.src.upAxis,
      bedCenter: job.bedCenter,
      mappingMode: job.mappingMode,
    });
    return { model, stats };
  } finally {
    setCandidateSource(null);
  }
}
