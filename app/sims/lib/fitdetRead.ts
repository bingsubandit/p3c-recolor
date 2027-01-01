// The job records in a folder of downloaded artifacts (searched with its folders), told apart by their file names.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrusaJob, SynthJob } from './fitdet';
import { parseGate0, type Gate0Record, type Inputs } from './fitdetStats';

export function readRecords(
  dir: string,
): Pick<Inputs, 'gate0' | 'synthetic' | 'prusa' | 'lofo'> {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  const read = (name: RegExp) =>
    files
      .filter((f) => name.test(f))
      .map((f) => readFileSync(join(dir, f), 'utf8'));
  const json = <T>(name: RegExp) => read(name).map((t) => JSON.parse(t) as T);
  return {
    gate0: read(/(^|\/)gate0-[^/]*\.md$/)
      .map(parseGate0)
      .filter((g): g is Gate0Record => g !== undefined),
    synthetic: json<SynthJob>(/(^|\/)synthetic-[^/]*\.json$/),
    prusa: json<PrusaJob>(/(^|\/)prusa-\d+\.json$/),
    lofo: json<PrusaJob>(/(^|\/)lofo-\d+\.json$/),
  };
}
