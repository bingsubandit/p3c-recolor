// Node module hook for scripts run with tsx: Vite's `?raw` imports (printer templates) load as a default string
// export, and `?worker` imports as a constructor that throws (browser workers do not exist in node). Use: node --import tsx --import ./scripts/rawImports.mjs scripts/<script>.ts
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(`
import { readFile } from 'node:fs/promises';
export async function load(url, context, next) {
  if (url.startsWith('file:') && url.endsWith('?raw')) {
    const text = await readFile(new URL(url.slice(0, -4)), 'utf8');
    return { format: 'module', source: 'export default ' + JSON.stringify(text) + ';', shortCircuit: true };
  }
  if (url.startsWith('file:') && url.includes("?worker"))
    return { format: 'module', source: 'export default class { constructor() { throw new Error("no browser workers in node"); } }', shortCircuit: true };
  return next(url, context);
}`),
);
