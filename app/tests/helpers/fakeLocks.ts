// The part of the Web Locks API the app uses (one origin's lock manager, shared by every "tab" of a test): shared and
// exclusive modes, `ifAvailable`, and a queue in the order of the requests.
type Job = (lock: object | null) => unknown;
interface Request {
  name: string;
  shared: boolean;
  grant: () => void;
}

export function fakeLocks() {
  const held = new Map<string, Request[]>();
  const waiting: Request[] = [];
  const free = (r: Request) =>
    (held.get(r.name) ?? []).every((h) => h.shared && r.shared);
  const pump = () => {
    const blocked = new Set<string>();
    for (const r of [...waiting]) {
      if (blocked.has(r.name)) continue;
      if (!free(r)) {
        blocked.add(r.name);
        continue;
      }
      waiting.splice(waiting.indexOf(r), 1);
      r.grant();
    }
  };
  return {
    request(
      name: string,
      a: { mode?: 'shared'; ifAvailable?: boolean } | Job,
      b?: Job,
    ): Promise<unknown> {
      const opts = typeof a === 'function' ? {} : a;
      const job = typeof a === 'function' ? a : b!;
      return new Promise((resolve, reject) => {
        const r: Request = {
          name,
          shared: opts.mode === 'shared',
          grant: () => {
            held.set(name, [...(held.get(name) ?? []), r]);
            queueMicrotask(async () => {
              try {
                resolve(await job({}));
              } catch (e) {
                reject(e);
              } finally {
                held.set(
                  name,
                  held.get(name)!.filter((h) => h !== r),
                );
                pump();
              }
            });
          },
        };
        if (
          opts.ifAvailable &&
          (!free(r) || waiting.some((w) => w.name === name))
        )
          return void Promise.resolve(job(null)).then(resolve, reject);
        waiting.push(r);
        pump();
      });
    },
  };
}
