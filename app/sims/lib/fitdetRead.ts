// The job records in a folder of downloaded artifacts (searched with its folders), told apart by their file names.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrusaJob, SynthJob } from './fitdet';
import { parseGate0, type Gate0Record, type Inputs } from './fitdetStats';

export function readRecords(
  dir: string,
  /** the unzipped artifacts of the first check's part P */
  storedDir: string,
  /** the partial records that a rerun replaced, if any */
  replacedDir?: string,
): Pick<
  Inputs,
  | 'gate0'
  | 'synthetic'
  | 'prusa'
  | 'lofo'
  | 'storedPrusa'
  | 'storedLofo'
  | 'replaced'
> {
  const reader = (folder: string) => {
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' });
    const read = (name: RegExp) =>
      files
        .filter((f) => name.test(f))
        .map((f) => readFileSync(join(folder, f), 'utf8'));
    const json = <T>(name: RegExp) => read(name).map((t) => JSON.parse(t) as T);
    return { read, json };
  };
  const { read, json } = reader(dir);
  const stored = reader(storedDir);
  const prusa = /(^|\/)prusa-\d+\.json$/;
  const lofo = /(^|\/)lofo-\d+\.json$/;
  const synthetic = /(^|\/)synthetic-[^/]*\.json$/;
  const replaced = replacedDir ? reader(replacedDir) : undefined;
  return {
    gate0: read(/(^|\/)gate0-[^/]*\.md$/)
      .map(parseGate0)
      .filter((g): g is Gate0Record => g !== undefined),
    synthetic: json<SynthJob>(synthetic),
    prusa: json<PrusaJob>(prusa),
    lofo: json<PrusaJob>(lofo),
    storedPrusa: stored.json<PrusaJob>(prusa),
    storedLofo: stored.json<PrusaJob>(lofo),
    replaced: {
      synthetic: replaced?.json<SynthJob>(synthetic) ?? [],
      prusa: replaced?.json<PrusaJob>(prusa) ?? [],
      lofo: replaced?.json<PrusaJob>(lofo) ?? [],
    },
  };
}
