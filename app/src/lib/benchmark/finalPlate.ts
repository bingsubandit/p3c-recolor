// The final job-1 evaluation plate (stage 2 S10 step 8; s9-part2-design-2026-12-16.md section 4.3 steps 2 to 5 and 7,
// section 5 step 8). From recipes-v2.json (the 28 frozen recipes plus the 4 optimizer-slot recipes of the freeze) it
//   1. assigns the 32 cells (evalPlate.assignPlate: the design 3.3 rule, a function of the recipe list v2 alone) and
//      builds the 3MF with both card plans embedded (evalPlate.buildPlate; the Dec 13 geometry and the export template
//      are unchanged);
//   2. checks the export template rules of the 3MF: Metadata/slice_info.config with Application version 02.09.02.62,
//      filament_settings_*.config present, and, when the provisional plate is given, those template entries byte-equal
//      to it (docs/bambu-studio-notes.md: otherwise Bambu Studio shows a custom "project inside preset" printer);
//   3. runs tools/check_3mf.py (it must print OK);
//   4. slices with bambu-studio-cli (02.09.02.62) when it is installed and reads total time and grams, then runs
//      card_slice_check.py and gcode_check.py --cells per card (every cell's outer-wall tools and every sub-layer height
//      equal the recipe);
//   5. applies the stop rule: "re-ask if final slice time over approved + 10 %" (project/print-queue.md row 1; design
//      4.3 step 7). Approved: 3 h 47 m (owner, Dec 17), so the limit is 14982 s. A plate that is not sliced, whose
//      checks fail, or whose time is over the limit has `stopRule.passed` false or null and must not be printed;
//   6. writes plate.json (the record job1Score.ts reads), plan_A.json, plan_B.json, the 3MF, the layouts and the
//      assignment (recipe keys, strata, optimizer slots and their targets; no colour value).
// Refuses to overwrite: every file name is checked absent first. Node only; the external tools are seams for the tests.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import {
  APPROVED_SECONDS,
  assignPlate,
  buildPlate,
  PLATE_SEED,
  stopSeconds,
  type EvalList,
  type SlotRecipe,
} from './evalPlate';
import { PLATE_RECORD_SCHEMA, type PlateRecord } from './job1Score';
import { sha256Hex } from './registrationCache';
import { canonicalJson } from './targets';

export const BAMBU_STUDIO_VERSION = '02.09.02.62';

export interface SliceResult {
  totalSeconds: number;
  mainSeconds: number;
  /** per filament slot (1-based): total grams including purge and tower, and grams in the model */
  grams: { slot: number; total: number; model: number }[];
  gcodeFile: string | null;
}
export interface ToolRun {
  ok: boolean;
  output: string;
}

export interface FinalPlateOptions {
  recipesV2Text: string;
  /** a new folder for every output (each file name is checked absent) */
  outDir: string;
  /** the repository root (tools/ and project/test-prints/card/ are read from it) */
  repoRoot: string;
  /** the provisional 3MF (an LFS file; absent or a pointer: the byte-equality part of the template check is skipped) */
  provisional3mf?: string;
  approvedSeconds?: number;
  /** test seams; default: python3 tools/check_3mf.py, bambu-studio-cli (when installed), the slice checkers */
  check3mf?: (file: string) => ToolRun;
  slice?: (file: string) => SliceResult | null;
  /** project/test-prints/card/card_slice_check.py (the caller passes it: app/src does not read project/); without it the per-card slice check is not run and `checks` stays null */
  cardSliceCheckScript?: string;
  sliceChecks?: (
    gcode: string,
    layouts: { name: string; layout: string; cells: string }[],
  ) => ToolRun;
}

const run = (cmd: string, args: string[], cwd?: string): ToolRun => {
  try {
    return {
      ok: true,
      output: execFileSync(cmd, args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 1 << 26,
      }),
    };
  } catch (e) {
    const x = e as { stdout?: string; stderr?: string; message: string };
    return {
      ok: false,
      output: `${x.stdout ?? ''}${x.stderr ?? ''}${x.message}`,
    };
  }
};

/** Whether bambu-studio-cli is on the path. */
export const sliceCliInstalled = (): boolean =>
  run('bash', ['-c', 'command -v bambu-studio-cli']).ok;

/** Slices with bambu-studio-cli in a scratch folder under /tmp (the wrapper binds only /tmp and /root). */
export function sliceWithCli(file: string): SliceResult | null {
  if (!sliceCliInstalled()) return null;
  const work = mkdtempSync(join('/tmp', 'job1-slice-'));
  const input = join(work, 'plate.3mf');
  copyFileSync(file, input);
  const r = run(
    'bambu-studio-cli',
    ['--slice', '0', '--outputdir', work, input],
    work,
  );
  const resultFile = join(work, 'result.json');
  if (!existsSync(resultFile))
    throw new Error(`the slice wrote no result.json: ${r.output.slice(-400)}`);
  const d = JSON.parse(readFileSync(resultFile, 'utf8')) as {
    return_code: number;
    error_string?: string;
    sliced_plates: {
      total_predication: number;
      main_predication: number;
      filaments?: {
        id?: number;
        total_used_g?: number;
        main_used_g?: number;
      }[];
    }[];
  };
  if (d.return_code !== 0)
    throw new Error(`the slice failed: ${d.error_string ?? d.return_code}`);
  const p = d.sliced_plates[0];
  return {
    totalSeconds: p.total_predication,
    mainSeconds: p.main_predication,
    grams: (p.filaments ?? []).map((f, i) => ({
      slot: f.id ?? i + 1,
      total: f.total_used_g ?? 0,
      model: f.main_used_g ?? 0,
    })),
    gcodeFile: join(work, 'plate_1.gcode'),
  };
}

/** The export template rules of a plate 3MF (see the header). Returns the problems; empty means the rules hold. */
export async function templateRulesProblems(
  bytes: Uint8Array,
  reference?: Uint8Array,
): Promise<string[]> {
  const problems: string[] = [];
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const info = zip.file('Metadata/slice_info.config');
  if (!info) problems.push('Metadata/slice_info.config is missing');
  else {
    const t = await info.async('string');
    if (!t.includes(`value="${BAMBU_STUDIO_VERSION}"`))
      problems.push(`slice_info.config does not carry ${BAMBU_STUDIO_VERSION}`);
  }
  const fil = names.filter((n) =>
    /^Metadata\/filament_settings_\d+\.config$/.test(n),
  );
  if (!fil.length) problems.push('no Metadata/filament_settings_*.config');
  if (!zip.file('Metadata/project_settings.config'))
    problems.push('Metadata/project_settings.config is missing');
  if (reference) {
    const ref = await JSZip.loadAsync(reference);
    const isPlan = (n: string) => /^Metadata\/p3c_card_plan/.test(n);
    const refNames = Object.keys(ref.files).filter(
      (n) => !ref.files[n].dir && !isPlan(n),
    );
    const mine = names.filter((n) => !isPlan(n));
    if (refNames.sort().join('|') !== mine.sort().join('|'))
      problems.push('the 3MF holds other entries than the provisional plate');
    for (const n of ['Metadata/slice_info.config', ...fil]) {
      const a = ref.file(n);
      const b = zip.file(n);
      if (!a || !b) {
        problems.push(`${n} is not in both plates`);
        continue;
      }
      const [x, y] = await Promise.all([a, b].map((f) => f.async('string')));
      if (x !== y) problems.push(`${n} differs from the provisional plate`);
    }
  }
  return problems;
}

export interface FinalPlateResult {
  record: PlateRecord;
  plateFile: string;
  threeMfFile: string;
  slice: SliceResult | null;
  problems: string[];
}

export async function buildFinalPlate(
  o: FinalPlateOptions,
): Promise<FinalPlateResult> {
  const out = resolve(o.outDir);
  const files = [
    'p3c_eval2b_job1.3mf',
    'plate.json',
    'assignment.json',
    'plan_A.json',
    'plan_B.json',
    'layout_A.json',
    'layout_B.json',
    'cells_A.json',
    'cells_B.json',
  ];
  const present = files.filter((f) => existsSync(join(out, f)));
  if (present.length)
    throw new Error(`refusing to overwrite: ${present.join(', ')} in ${out}`);
  const v2 = JSON.parse(o.recipesV2Text) as EvalList & {
    slots: (SlotRecipe & { target: string })[];
    recipesV1Sha256: string;
  };
  const assignment = assignPlate(
    v2,
    v2.slots.map((s) => ({ c: s.c, r: s.r, target: s.target })),
  );
  const built = await buildPlate(assignment, undefined, { frontMark: true });
  mkdirSync(out, { recursive: true });
  const threeMfFile = join(out, 'p3c_eval2b_job1.3mf');
  writeFileSync(threeMfFile, built.bytes, { flag: 'wx' });
  const problems: string[] = [];

  // the export template rules
  let reference: Uint8Array | undefined;
  if (o.provisional3mf && existsSync(o.provisional3mf)) {
    const b = readFileSync(o.provisional3mf);
    if (b[0] === 0x50 && b[1] === 0x4b) reference = new Uint8Array(b); // a zip, not an LFS pointer
  }
  problems.push(...(await templateRulesProblems(built.bytes, reference)));

  // check_3mf.py: must print OK
  const check = (
    o.check3mf ??
    ((f) => run('python3', [join(o.repoRoot, 'tools/check_3mf.py'), f]))
  )(threeMfFile);
  const checkOk = check.ok && /^OK\b/m.test(check.output);
  if (!checkOk)
    problems.push(`check_3mf did not print OK: ${check.output.slice(-300)}`);
  if (/warning/i.test(check.output))
    problems.push(`check_3mf printed a warning: ${check.output.slice(-300)}`);

  // layouts and plans
  for (const l of built.layouts) {
    writeFileSync(
      join(out, `layout_${l.name}.json`),
      JSON.stringify(l.layout),
      { flag: 'wx' },
    );
    writeFileSync(join(out, `cells_${l.name}.json`), JSON.stringify(l.cells), {
      flag: 'wx',
    });
  }
  for (const p of built.planFiles)
    writeFileSync(join(out, `plan_${p.name}.json`), p.text, { flag: 'wx' });

  // the slice, its checks and the stop rule
  const sliced = (o.slice ?? sliceWithCli)(threeMfFile);
  let sliceChecks: ToolRun | null = null;
  if (sliced?.gcodeFile && (o.sliceChecks || o.cardSliceCheckScript)) {
    sliceChecks = (
      o.sliceChecks ??
      ((gcode, layouts) => {
        const outs = layouts.map((l) => {
          const a = run('python3', [o.cardSliceCheckScript!, gcode, l.layout]);
          const yFace = (
            JSON.parse(readFileSync(l.layout, 'utf8')) as { yFace: number }
          ).yFace;
          const b = run('python3', [
            join(o.repoRoot, 'tools/gcode_check.py'),
            gcode,
            '--cells',
            l.cells,
            '--y-front',
            String(yFace),
          ]);
          return {
            ok: a.ok && b.ok && /ALL CELLS OK/.test(a.output),
            output: `${l.name}: ${a.output.split('\n').slice(-2).join(' ')} | gcode_check exit ${b.ok ? 0 : 1}`,
          };
        });
        return {
          ok: outs.every((x) => x.ok),
          output: outs.map((x) => x.output).join('\n'),
        };
      })
    )(
      sliced.gcodeFile,
      built.layouts.map((l) => ({
        name: l.name,
        layout: join(out, `layout_${l.name}.json`),
        cells: join(out, `cells_${l.name}.json`),
      })),
    );
    if (!sliceChecks.ok)
      problems.push(`slice checks failed: ${sliceChecks.output.slice(-400)}`);
  }
  const approved = o.approvedSeconds ?? APPROVED_SECONDS;
  const limit = stopSeconds(approved);
  let passed: boolean | null;
  let reason: string;
  if (!sliced) {
    passed = null;
    reason =
      'not sliced (bambu-studio-cli is not installed): the stop rule cannot be applied';
  } else if (sliced.totalSeconds > limit) {
    passed = false;
    reason = `slice time ${Math.round(sliced.totalSeconds)} s is over the limit ${Math.round(limit)} s (approved ${approved} s + 10 %): re-ask the owner before printing`;
  } else if (problems.length) {
    passed = false;
    reason = `checks failed: ${problems.join('; ')}`;
  } else {
    passed = true;
    reason = `slice time ${Math.round(sliced.totalSeconds)} s is within the limit ${Math.round(limit)} s (approved ${approved} s + 10 %)`;
  }
  const record: PlateRecord & Record<string, unknown> = {
    schema: PLATE_RECORD_SCHEMA,
    recipesV2Sha256: sha256Hex(o.recipesV2Text),
    threeMfSha256: sha256Hex(built.bytes),
    cards: built.planFiles.map((p) => ({
      name: p.name as 'A' | 'B',
      planFile: `plan_${p.name}.json`,
      planSha256: sha256Hex(p.text),
    })),
    stopRule: { passed, reason },
    check3mf: checkOk ? 'OK' : 'FAILED',
    approvedSeconds: approved,
    limitSeconds: limit,
    slice: sliced
      ? {
          totalSeconds: sliced.totalSeconds,
          mainSeconds: sliced.mainSeconds,
          grams: sliced.grams,
          checks: sliceChecks?.ok ?? null,
        }
      : null,
    templateRules: problems.length ? problems : 'OK',
    splitSlot: assignment.splitSlot,
    blanks: assignment.cards.flatMap((c) =>
      c.rows.flatMap((r, ri) =>
        r.flatMap((x, ci) =>
          x.blank
            ? [
                {
                  card: c.name,
                  row: ri + 1,
                  col: ci + 1,
                  optimizerSlot: x.optimizerSlot,
                  target: x.target,
                  note: 'blank, base filament, not measured',
                },
              ]
            : [],
        ),
      ),
    ),
    seed: PLATE_SEED,
    bambuStudioVersion: BAMBU_STUDIO_VERSION,
  };
  const plateFile = join(out, 'plate.json');
  writeFileSync(plateFile, canonicalJson(record), { flag: 'wx' });
  writeFileSync(
    join(out, 'assignment.json'),
    `${JSON.stringify(
      {
        recipesV2Sha256: record.recipesV2Sha256,
        seed: PLATE_SEED,
        splitSlot: assignment.splitSlot,
        cardPlanIds: built.plans.map((p) => p.planId),
        cards: assignment.cards.map((c) => ({
          name: c.name,
          rows: c.rows.map((r) =>
            r.map((x) => ({
              slots: x.slots,
              ratios: x.ratios,
              stratum: x.stratum,
              ...(x.optimizerSlot
                ? { optimizerSlot: x.optimizerSlot, target: x.target }
                : {}),
              ...(x.blank
                ? { blank: true, note: 'blank, base filament, not measured' }
                : {}),
            })),
          ),
        })),
      },
      null,
      1,
    )}\n`,
    { flag: 'wx' },
  );
  return { record, plateFile, threeMfFile, slice: sliced, problems };
}
