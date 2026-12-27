// The runtime import graph of some TypeScript files: static imports and re-exports that are not type-only, dynamic
// imports and `new URL(..., import.meta.url)` workers, followed through relative paths. Packages are left out.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { parseSync } from 'vite';

export function importGraph(dir: string, roots: readonly string[]): string[] {
  const seen = new Set<string>();
  const walk = (file: string) => {
    const key = relative(dir, file);
    if (seen.has(key)) return;
    seen.add(key);
    if (!/\.tsx?$/.test(file)) return;
    const text = readFileSync(file, 'utf8');
    const { module } = parseSync(file, text);
    const specs: string[] = [];
    for (const i of module.staticImports)
      if (!i.entries.length || i.entries.some((e) => !e.isType))
        specs.push(i.moduleRequest.value);
    for (const x of module.staticExports)
      for (const e of x.entries)
        if (e.moduleRequest && !e.isType) specs.push(e.moduleRequest.value);
    for (const d of module.dynamicImports) {
      const s = text.slice(d.moduleRequest.start, d.moduleRequest.end);
      if (!/^['"]/.test(s))
        throw new Error(`${key}: dynamic import of a computed path (${s})`);
      specs.push(s.slice(1, -1));
    }
    for (const u of text.matchAll(
      /new URL\(\s*['"]([^'"]+)['"],\s*import\.meta\.url/g,
    ))
      specs.push(u[1]);
    for (const spec of specs) {
      if (!spec.startsWith('.')) continue;
      const base = resolve(dirname(file), spec.split('?')[0]);
      const hit = ['', '.ts', '.tsx', '.json', '/index.ts']
        .map((ext) => base + ext)
        .find((c) => existsSync(c) && statSync(c).isFile());
      if (!hit) throw new Error(`${key}: cannot resolve ${spec}`);
      walk(hit);
    }
  };
  for (const r of roots) walk(resolve(dir, r));
  return [...seen].sort();
}
