// The job records in a folder of downloaded artifacts (searched with its folders), told apart by their file names.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  FOLDS,
  LOFO_PARTS,
  SET_NAMES,
  type PrusaJob,
  type Spec,
  type SynthJob,
} from './fitdet';
import {
  parseGate0,
  parseGate0Table,
  type Gate0Record,
  type Inputs,
} from './fitdetStats';

/** The job names of FITDET_FAILED: empty entries are dropped, a name that is no job of the run is refused. */
export function failedJobs(text: string | undefined, spec: Spec): string[] {
  const jobs = [
    ...Object.keys(spec.cardJobs),
    ...SET_NAMES.map((set) => `gate0-${set}`),
    ...Array.from({ length: FOLDS }, (_, j) => `prusa-${j}`),
    ...Array.from({ length: LOFO_PARTS }, (_, j) => `lofo-${j}`),
  ];
  const names = (text ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter((n) => n);
  const unknown = names.filter((n) => !jobs.includes(n));
  if (unknown.length)
    throw new Error(`detfit check: no job '${unknown.join("', '")}'`);
  return names;
}

export function readRecords(
  dir: string,
  /** the unzipped artifacts of the first check's part P */
  storedDir: string,
  /** the partial records that a rerun replaced, if any */
  replacedDir?: string,
): Pick<
  Inputs,
  | 'gate0'
  | 'gate0Tables'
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
  const gate0 = /(^|\/)gate0-[^/]*\.md$/;
  const replaced = replacedDir ? reader(replacedDir) : undefined;
  return {
    gate0: read(gate0)
      .map(parseGate0)
      .filter((g): g is Gate0Record => g !== undefined),
    gate0Tables: read(gate0).map(parseGate0Table),
    synthetic: json<SynthJob>(synthetic),
    prusa: json<PrusaJob>(prusa),
    lofo: json<PrusaJob>(lofo),
    storedPrusa: stored.json<PrusaJob>(prusa),
    storedLofo: stored.json<PrusaJob>(lofo),
    replaced: {
      gate0: replaced?.read(gate0).map(parseGate0Table) ?? [],
      synthetic: replaced?.json<SynthJob>(synthetic) ?? [],
      prusa: replaced?.json<PrusaJob>(prusa) ?? [],
      lofo: replaced?.json<PrusaJob>(lofo) ?? [],
    },
  };
}
