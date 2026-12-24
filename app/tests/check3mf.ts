// Runs tools/check_3mf.py on 3mf bytes (the structural check every exported 3mf must pass).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const SCRIPT = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../tools/check_3mf.py',
);

export const hasPython = (): boolean =>
  spawnSync('python3', ['--version']).status === 0;

/** Returns the checker's output; throws (with its output) when it reports errors. */
export function check3mf(bytes: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), 'check3mf-'));
  try {
    const f = join(dir, 'plate.3mf');
    writeFileSync(f, bytes);
    return execFileSync('python3', [SCRIPT, f], { encoding: 'utf8' });
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    throw new Error(
      `check_3mf.py failed:\n${err.stdout ?? ''}${err.stderr ?? ''}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** In-process mesh check: unique object ids across model files; every mesh closed, consistently oriented, no degenerate triangles. */
export async function meshProblems(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const out: string[] = [];
  const ids = new Map<string, string>();
  for (const name of Object.keys(zip.files).filter((n) =>
    n.endsWith('.model'),
  )) {
    const xml = await zip.file(name)!.async('string');
    for (const m of xml.matchAll(
      /<object id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g,
    )) {
      const [, id, body] = m;
      if (ids.has(id))
        out.push(`object id ${id} in ${ids.get(id)} and ${name}`);
      ids.set(id, name);
      if (!body.includes('<mesh>')) continue;
      const nv = [...body.matchAll(/<vertex /g)].length;
      const edges = new Map<string, number>();
      let bad = 0;
      for (const t of body.matchAll(
        /<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g,
      )) {
        const v = [+t[1], +t[2], +t[3]];
        if (v.some((i) => i >= nv) || new Set(v).size < 3) bad++;
        for (let k = 0; k < 3; k++) {
          const e = `${v[k]},${v[(k + 1) % 3]}`;
          edges.set(e, (edges.get(e) ?? 0) + 1);
        }
      }
      let open = 0;
      for (const [e, n] of edges) {
        const [a, b] = e.split(',');
        if (n !== 1 || edges.get(`${b},${a}`) !== 1) open++;
      }
      if (bad || open)
        out.push(
          `${name} object ${id}: ${bad} bad triangles, ${open} open or doubled edges`,
        );
    }
  }
  return out;
}
