// The export off the page's thread: the worker builds the same bytes as `exportP3C`, its errors reach the caller and
// closing the dialog ends it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LoadedModel } from '../types';
import { exportP3C, exportWith, type ExportContext } from './export';
import { runExport, type ExportJob } from './exportCore';
import { exportInWorker } from './exportRun';
import { load } from './load';

const workers: FakeWorker[] = [];
/** a worker that never answers */
let silent = false;
/** A worker on this thread: the job and the answer cross a structured clone, as they do in the browser. */
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  terminated = false;
  constructor() {
    workers.push(this);
  }
  postMessage(job: ExportJob) {
    if (silent) return;
    void runExport(structuredClone(job)).then(
      (done) => this.answer({ done }),
      (e: Error) => this.answer({ error: e.message }),
    );
  }
  private answer(data: unknown) {
    if (!this.terminated) this.onmessage?.({ data: structuredClone(data) });
  }
  terminate() {
    this.terminated = true;
  }
}
vi.mock('./export.worker?worker&inline', () => ({
  default: function () {
    return new FakeWorker();
  },
}));

let model: LoadedModel;
beforeAll(async () => {
  model = await load(
    new Uint8Array(
      readFileSync(
        fileURLToPath(
          new URL('../../../public/examples/lighthouse.3mf', import.meta.url),
        ),
      ),
    ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  workers.length = 0;
  silent = false;
});

const assignments = () =>
  model.usedExtruders.map((e, i) => ({
    sourceExtruder: e,
    recipe:
      i % 2
        ? { slots: [1 + (i % 3), 5], ratios: [0.3, 0.7] }
        : { slots: [1 + (i % 5)], ratios: [1] },
    previewHex: '#808080',
  }));
const inWorker = (ctx?: ExportContext, signal?: AbortSignal) =>
  exportWith(
    (job) => exportInWorker(job, signal),
    model,
    assignments(),
    ctx,
  );

describe('export in a worker', () => {
  it('builds the bytes and the report of exportP3C', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    vi.useFakeTimers({ toFake: ['Date'] });
    const reports: unknown[] = [];
    const ctx = { topRecipe: true, onTopReport: (r: unknown) => reports.push(r) };
    const here = await exportP3C(model, assignments(), ctx);
    const there = await inWorker(ctx);
    expect(workers).toHaveLength(1);
    expect(workers[0].terminated).toBe(true);
    expect(Buffer.from(there).equals(Buffer.from(here))).toBe(true);
    expect(reports[1]).toEqual(reports[0]);
  });

  it('passes the reason of a refusal on', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    await expect(
      exportWith(
        (job) =>
          exportInWorker({
            ...job,
            printer: { ...job.printer, physical: 96 },
          }),
        model,
        assignments(),
      ),
    ).rejects.toThrow(/at most 96 filaments in total/);
    expect(workers[0].terminated).toBe(true);
  });

  it('cancelling ends the worker; cancelled before the start, none is made', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    silent = true;
    const ac = new AbortController();
    const done = inWorker(undefined, ac.signal);
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    ac.abort();
    await expect(done).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0].terminated).toBe(true);
    await expect(inWorker(undefined, ac.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(workers).toHaveLength(1);
  });

  it('runs on this thread where there are no workers', async () => {
    vi.stubGlobal('Worker', undefined);
    expect((await inWorker()).length).toBeGreaterThan(1000);
    expect(workers).toHaveLength(0);
  });
});
