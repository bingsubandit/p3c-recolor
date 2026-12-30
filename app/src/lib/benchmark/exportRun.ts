// Export of the bundled painted cube under each arm's table (stage 1 plan, section 2 and step 10).
// For every arm: reset the optimizer, build the table, give the cube the recipes the app would (`assignModel`,
// hooks/useOpenModels.ts initPalette), export with the production exporter (`exportP3C`), run `tools/check_3mf.py` on the bytes,
// and apply the export guard: the fingerprint of the exported assignment (`recipesHash`) is recorded, and a second
// solve on the same table must change no colour (`changedColours` = 0), as the app's "late estimate" check does.
// An export that throws, a check_3mf that does not print OK, or a guard that sees a change is a FAILED export and
// is counted; nothing is dropped. A slice of the file in Bambu Studio is not run here (sliced agreement: unknown).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FilamentSet } from '../filaments';
import { changedColours, recipesHash } from '../exportGuard';
import {
  assignmentFor,
  recipeKey,
  setMatchLevel,
  setTable,
} from '../optimizer';
import { solve as paletteSolve } from '../palette';
import { load } from '../threemf/load';
import { exportP3C } from '../threemf/export';
import { ensureTopRecipes, hurryBackground } from '../topRecipe';
import type { ColorAssignment } from '../types';
import { predictRecordOf, resetOptimizerState, type ArmDef } from './arms';
import type { PredictRecord } from '../lightmodel/predictApi';
import { assignModel } from './assign';
import { sha256Hex } from './registrationCache';

export const CUBE_FILE = 'app/tests/fixtures/files/painted_cube.3mf';
export const CHECK_3MF = 'tools/check_3mf.py';

export interface ExportAttempt {
  arm: string;
  ok: boolean;
  /** why it failed (absent when ok) */
  failure?: string;
  file: string | null;
  bytes: number | null;
  sha256: string | null;
  /** check_3mf.py verdict ('OK') and its warnings, as printed */
  check: string | null;
  checkWarnings: string[];
  /** recipe per used source extruder as `recipeKey`, in extruder order */
  assignments: Record<number, string>;
  recipesHash: string | null;
  /** colours a second solve on the same table would change (the export guard); 0 = the export stays valid */
  guardChanged: number | null;
  /** the predict route and snapshot id behind the table the export used (1A M5) */
  predict?: PredictRecord;
}

/** What check_3mf.py printed: its verdict (the line that starts with OK) and its WARNING lines. */
export interface Check3mf {
  verdict: string;
  warnings: string[];
}

/** Run `python3 tools/check_3mf.py FILE`. Throws with the output when it exits non-zero or prints no OK line. */
export function runCheck3mf(root: string, file: string): Check3mf {
  let out: string;
  try {
    out = execFileSync('python3', [resolve(root, CHECK_3MF), file], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    const x = e as { stdout?: string; stderr?: string };
    throw new Error(
      `check_3mf.py failed: ${`${x.stdout ?? ''}${x.stderr ?? ''}`.trim().split('\n').slice(-6).join(' | ')}`,
    );
  }
  const lines = out.split('\n').map((l) => l.trim());
  if (!lines.some((l) => /^OK\b/.test(l)))
    throw new Error(
      `check_3mf.py did not print OK: ${lines.filter(Boolean).slice(0, 3).join(' | ')}`,
    );
  return {
    verdict: 'OK',
    warnings: lines.filter((l) => l.startsWith('WARNING')),
  };
}

export async function exportCube(
  root: string,
  def: ArmDef,
  outDir: string,
  /** the filament set the export fills the slots with (the app passes its active set the same way) */
  set: FilamentSet,
): Promise<ExportAttempt> {
  const attempt: ExportAttempt = {
    arm: def.id,
    ok: false,
    file: null,
    bytes: null,
    sha256: null,
    check: null,
    checkWarnings: [],
    assignments: {},
    recipesHash: null,
    guardChanged: null,
  };
  resetOptimizerState();
  try {
    // the app's matching; a table with white at 1 (hex mixes) says so itself
    if (def.matchLevel !== undefined) setMatchLevel(def.matchLevel);
    const table = await def.build();
    attempt.predict = predictRecordOf(def, table);
    setTable(table);
    const model = await load(readFileSync(resolve(root, CUBE_FILE)));
    const a = assignModel(model);
    const assignments: ColorAssignment[] = model.usedExtruders.map((e) =>
      assignmentFor(e, a.recipes[e]),
    );
    attempt.recipesHash = recipesHash(a.recipes);
    for (const e of model.usedExtruders)
      attempt.assignments[e] = recipeKey(a.recipes[e]);
    // as the app exports: the top recipes on
    const release = hurryBackground();
    await ensureTopRecipes(assignments.map((x) => x.recipe)).finally(release);
    const bytes = await exportP3C(model, assignments, {
      set,
      topRecipe: true,
    });
    mkdirSync(outDir, { recursive: true });
    const file = resolve(outDir, `painted_cube-${def.id}.3mf`);
    writeFileSync(file, bytes);
    attempt.file = file;
    attempt.bytes = bytes.length;
    attempt.sha256 = sha256Hex(bytes);
    const chk = runCheck3mf(root, file);
    attempt.check = chk.verdict;
    attempt.checkWarnings = chk.warnings;
    // export guard: the table did not change, so a new solve must keep every colour
    const again = paletteSolve(a.state, a.areas, undefined, { force: true });
    attempt.guardChanged = changedColours(a.state, a.areas, again.recipes);
    if (attempt.guardChanged !== 0)
      throw new Error(
        `export guard: a second solve on the same table changes ${attempt.guardChanged} colours`,
      );
    attempt.ok = true;
  } catch (e) {
    attempt.failure = String((e as Error).message ?? e);
  } finally {
    resetOptimizerState();
  }
  return attempt;
}

/** Export the cube under every arm, one at a time (module-global optimizer state). */
export async function exportCubes(
  root: string,
  arms: readonly ArmDef[],
  outDir: string,
  set: FilamentSet,
): Promise<ExportAttempt[]> {
  const out: ExportAttempt[] = [];
  for (const def of arms) out.push(await exportCube(root, def, outDir, set));
  return out;
}
