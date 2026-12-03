// Versioned JSON envelope: `{ v, ...data }`. A migration upgrades data of version n to n + 1 and must be
// pure. Unknown / newer / malformed input yields null, which callers treat as "start clean".

export type Migration = (
  old: Record<string, unknown>,
) => Record<string, unknown>;

/** Migrations by the version they upgrade FROM: migrations[1] turns v1 data into v2 data. */
export type Migrations = Record<number, Migration>;

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * Bring `raw` to `current`. Returns null when it is not an envelope, is from the future, a step is missing
 * or a migration throws. The result carries `v: current`.
 */
export function migrate(
  raw: unknown,
  current: number,
  migrations: Migrations,
): Record<string, unknown> | null {
  if (!isObj(raw)) return null;
  const start = raw.v;
  if (
    typeof start !== 'number' ||
    !Number.isInteger(start) ||
    start < 1 ||
    start > current
  )
    return null;
  let v: number = start;
  let data: Record<string, unknown> = raw;
  try {
    while (v < current) {
      const step = migrations[v];
      if (!step) return null;
      data = { ...step(data), v: v + 1 };
      v++;
    }
  } catch {
    return null;
  }
  return { ...data, v: current };
}
