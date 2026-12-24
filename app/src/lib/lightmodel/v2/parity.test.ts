// Kernel parity: runKernel must reproduce recorded results on the geometry classes, every opt-in feature and random
// inputs (tests/helpers/kernelParity.ts). The record was made with the TypeScript kernel that wasm/kernel.rs replaced.
// `steps` must be identical (same random numbers, same branches); the other numbers within CROSS_PLATFORM. With
// interface planes on, a region end that falls exactly on a layer plane is decided by the last bit, so a change of
// math library can move single paths there (4 of 101 513 inputs in the port's comparison; none of these).
// After an intended change of the kernel's results, record again (then format with sudsy):
// RECORD_PARITY=1 npx vitest run v2/parity
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { setupClasses } from '../../../../tests/helpers/geometryClasses';
import {
  ALL_GRADS,
  CROSS_PLATFORM,
  EXACT,
  FUZZ_CASES,
  decodeInput,
  diffOutputs,
  edgeCases,
  encodeInput,
  encodeOutput,
  fuzzCases,
  optCases,
  type Case,
} from '../../../../tests/helpers/kernelParity';
import { adTail } from './ad';
import { runKernel } from './kernel';
import { buildKernelInput } from './predict';
import type { KernelInput } from './types';

const FILE = resolve(process.cwd(), 'tests/fixtures/kernel-parity.json');
const RECORD = !!process.env.RECORD_PARITY;
/** Rows whose tail-on form is part of the class group. */
const TAIL_ROWS = ['F:skinW:1', 'F:skinK:1', 'T:top:1', 'T:wedgeW:0:1'];

interface Fixture {
  /** [id, encoded KernelInput] of the class group, 3 channels per row */
  classes: [string, unknown][];
  /** case id -> encoded output */
  expected: Record<string, string>;
}

/** The class inputs as the model builds them now (only used to record, and to check nothing is missing). */
function buildClasses(): Case[] {
  const { truth, picks } = setupClasses();
  const out: Case[] = [];
  for (const p of picks)
    for (let ch = 0; ch < 3; ch++) {
      const input = buildKernelInput(
        truth,
        p.recipe,
        p.geometry,
        ch,
        4000,
        1,
        ALL_GRADS,
      ).input;
      out.push({ id: `class ${p.id} ch${ch}`, input });
      if (!TAIL_ROWS.includes(p.id)) continue;
      const tail = adTail(input);
      if (!tail) throw new Error(`no tail operator for ${p.id}`);
      out.push({ id: `tail ${p.id} ch${ch}`, input: { ...input, tail } });
    }
  return out;
}

const built = buildClasses();
const stored = JSON.parse(readFileSync(FILE, 'utf8')) as Fixture;
// recording keeps every stored result that still matches, so its diff shows what a change moved
const fixture: Fixture = RECORD
  ? {
      classes: built.map((c) => [c.id, encodeInput(c.input)]),
      expected: stored.expected,
    }
  : stored;
const classes: Case[] = fixture.classes.map(([id, j]) => ({
  id,
  input: decodeInput(j),
}));
const groups: [string, Case[]][] = [
  ['geometry classes', classes],
  ['opt-in features', optCases(classes.filter((c) => c.id.endsWith('ch1')))],
  ['limits', edgeCases()],
  ['random inputs', fuzzCases()],
];
const run = (input: KernelInput): string => encodeOutput(runKernel(input));

describe('kernel parity', () => {
  it('covers every geometry class, tail on where asked', () => {
    const ids = (c: Case[]) => c.map((x) => x.id).sort();
    expect(ids(classes)).toEqual(ids(built));
    const geometry = (c: Case[]) =>
      new Map(c.map((x) => [x.id, x.input.geometry]));
    expect(geometry(classes)).toEqual(geometry(built));
  });

  it('every tail row ends paths in the tail', () => {
    for (const row of TAIL_ROWS) {
      const cases = classes.filter((c) => c.id.startsWith(`tail ${row} ch`));
      expect(cases, row).toHaveLength(3);
      const used = cases.some(
        (c) =>
          runKernel(c.input).steps !==
          runKernel({ ...c.input, tail: undefined }).steps,
      );
      expect(used, row).toBe(true);
    }
  });

  it('the comparison notices a change in the last bit, a field or a step', () => {
    const o = runKernel({ ...classes[0].input, photons: 200 });
    const want = encodeOutput(o);
    const bumped = encodeOutput({ ...o, value: o.value * (1 + 2.3e-16) });
    expect(diffOutputs(want, bumped, EXACT)).toHaveLength(1);
    expect(diffOutputs(want, bumped, CROSS_PLATFORM)).toEqual([]);
    const off = encodeOutput({ ...o, value: o.value * (1 + 1e-8) });
    expect(diffOutputs(want, off, CROSS_PLATFORM)).toHaveLength(1);
    const step = encodeOutput({ ...o, steps: o.steps + 1 });
    expect(diffOutputs(want, step, CROSS_PLATFORM)).toHaveLength(1);
    const less = encodeOutput({ ...o, dRi: undefined });
    expect(diffOutputs(want, less, CROSS_PLATFORM)).toHaveLength(1);
  });

  for (const [name, cases] of groups)
    it(`${name}: ${cases.length} cases`, () => {
      const bad: string[] = [];
      for (const c of cases) {
        const got = run(c.input);
        const old = fixture.expected[c.id];
        if (RECORD && (!old || diffOutputs(old, got, CROSS_PLATFORM).length))
          fixture.expected[c.id] = got;
        const want = fixture.expected[c.id];
        expect(want, `${c.id} is not recorded`).toBeDefined();
        const d = diffOutputs(want, got, CROSS_PLATFORM);
        if (d.length) bad.push(`${c.id}: ${d.slice(0, 3).join('; ')}`);
      }
      expect(bad.slice(0, 10), `${bad.length} cases differ`).toEqual([]);
    });

  it('records', () => {
    if (!RECORD) return;
    expect(fuzzCases()).toHaveLength(FUZZ_CASES);
    writeFileSync(FILE, `${JSON.stringify(fixture, null, 2)}\n`);
  });
});
