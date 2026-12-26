// Reading a 3MF as plain data. It comes back without its zip handle: JSZip objects do not cross threads, and
// opening one only reads the central directory, which the page does itself (load/run.ts).
import { load, type RawModel } from '../threemf/load';
import type { LoadedModel } from '../types';

export interface ReadThreemf {
  model: Omit<LoadedModel, 'raw'>;
  nSource: number;
}

export async function readThreemfJob(bytes: ArrayBuffer): Promise<ReadThreemf> {
  const { raw, ...model } = await load(bytes);
  return { model, nSource: (raw as RawModel).nSource };
}
