// The stored state of a browser as tests/fixtures/released/*/browser.json holds it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Stored {
  local: Record<string, string | { file: string }>;
  idb: Record<string, unknown>;
}

const ROOT = resolve(__dirname, '../../..');

/** Picture records hold bytes: `{ $type, $bytes }` in the fixture. */
const bytes = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(bytes);
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  if (typeof o.$bytes === 'string') {
    const u8 = Uint8Array.from(Buffer.from(o.$bytes, 'base64'));
    return o.$type === 'ArrayBuffer' ? u8.buffer : u8;
  }
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, bytes(x)]));
};

/** Write the state into the (empty) stand-ins of localStorage and of IndexedDB's one store. */
export function writeStored(
  s: Stored,
  local: Map<string, string>,
  stores: Map<string, Map<string, unknown>>,
): void {
  for (const [k, v] of Object.entries(s.local))
    local.set(
      k,
      typeof v === 'string' ? v : readFileSync(resolve(ROOT, v.file), 'utf8'),
    );
  if (!stores.has('kv')) stores.set('kv', new Map());
  for (const [k, v] of Object.entries(s.idb))
    stores.get('kv')!.set(k, bytes(v));
}
