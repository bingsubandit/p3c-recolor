// Reading a textured model and reducing it to colours as plain data in and out, so that a worker can run it.
import {
  runConvertJob,
  type ConvertJob,
  type Converted,
} from '../textured/convertJob';
import { readTexturedFiles, type InputFile } from '../textured/read';
import type { MissingKind, SourceMesh } from '../textured/types';

export type LoadJob =
  | { kind: 'textured'; files: InputFile[]; convert: Omit<ConvertJob, 'src'> }
  | { kind: 'convert'; job: ConvertJob };

export interface ReadTextured {
  src: SourceMesh;
  converted: Converted;
}

/** Which half of a textured open failed: the file could not be read, or its colours could not be made. */
export type LoadStage = 'read' | 'convert';

export class LoadError extends Error {
  stage: LoadStage;
  /** kinds of files without which the model cannot be read */
  missing?: MissingKind[];
  constructor(message: string, stage: LoadStage, missing?: MissingKind[]) {
    super(message);
    this.stage = stage;
    this.missing = missing;
  }
}

const during = async <T>(
  stage: LoadStage,
  f: () => T | Promise<T>,
): Promise<T> => {
  try {
    return await f();
  } catch (e) {
    throw new LoadError(
      (e as Error).message,
      stage,
      (e as Partial<LoadError>).missing,
    );
  }
};

export async function readTexturedJob(
  files: InputFile[],
  convert: Omit<ConvertJob, 'src'>,
): Promise<ReadTextured> {
  const src = await during('read', () => readTexturedFiles(files));
  const converted = await during('convert', () =>
    runConvertJob({ ...convert, src }),
  );
  return { src, converted };
}

export async function runLoadJob(
  job: LoadJob,
): Promise<ReadTextured | Converted> {
  if (job.kind === 'textured') return readTexturedJob(job.files, job.convert);
  return runConvertJob(job.job);
}
