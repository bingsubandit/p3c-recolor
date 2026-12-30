// How many workers a search uses; what they compute is tested in cardDetectV2.slow.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planCard } from './card';
import {
  detectCardInPhoto,
  type FinderRequest,
  type FinderResponse,
} from './cardFinderClient';

/** what each worker was sent, in the order the workers were started */
const { sent } = vi.hoisted(() => ({ sent: [] as FinderRequest[][] }));

vi.mock('./cardFinder.worker?worker&inline', () => ({
  default: class {
    onmessage?: (e: { data: FinderResponse }) => void;
    private readonly got: FinderRequest[] = [];
    constructor() {
      sent.push(this.got);
    }
    postMessage(m: FinderRequest) {
      this.got.push(m);
      const reply = (data: FinderResponse) =>
        queueMicrotask(() => this.onmessage?.({ data }));
      const done = { confidence: 0, reasons: [] };
      if (m.kind === 'seeds') reply({ kind: 'seeds', seeds: [] });
      else if (m.kind === 'find' && m.farm)
        reply({
          kind: 'jobs',
          step: { progress: 0, to: 1, jobs: Array(18).fill({}) },
        });
      else reply({ kind: 'done', detection: done });
    }
    terminate() {}
  },
}));

afterEach(() => {
  sent.length = 0;
  vi.unstubAllGlobals();
});

describe('card search workers', () => {
  it.each([
    [1, 0],
    [2, 2],
    [3, 2],
    [4, 3],
    [16, 4],
  ])('%i hardware threads: %i helpers', async (threads, helpers) => {
    vi.stubGlobal('Worker', class {});
    vi.stubGlobal('navigator', { hardwareConcurrency: threads });
    await detectCardInPhoto(
      { width: 1, height: 1, data: new Uint8ClampedArray(4) },
      planCard(),
    );
    expect(sent).toHaveLength(1 + helpers);
    expect(
      sent
        .slice(1)
        .flat()
        .filter((m) => m.kind === 'seeds'),
    ).toHaveLength(helpers && 18);
  });
});
