import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../benchmark/lightUtil';
import { assignmentFor, DEFAULT_PARAMS } from '../optimizer';
import * as palette from '../palette';
import { exportP3C } from '../threemf/export';
import { load } from '../threemf/load';
import { createProjectHistory, emptyDoc, type ProjectDoc } from './store';

vi.mock('../palette', async (importOriginal) => {
  const m = await importOriginal<typeof import('../palette')>();
  return { ...m, solve: vi.fn(m.solve) };
});

const FIX = fileURLToPath(
  new URL('../../../tests/fixtures/files/', import.meta.url),
);
const HEXES = ['#D8402A', '#3A7BC8', '#E8C23A', '#20A060', '#802080'];

async function setup() {
  const m = await load(
    new Uint8Array(readFileSync(join(FIX, 'painted_cube.3mf'))),
  );
  const areas = palette.surfaceAreas(
    m.positions,
    m.states,
    m.usedExtruders[0] ?? 1,
  );
  const targets: Record<number, string> = {};
  for (const e of m.usedExtruders) targets[e] = m.sourcePalette[e - 1];
  const base = palette.emptyState(m.usedExtruders, targets);
  const pal = {
    ...base,
    recipes: palette.solve(base, areas, DEFAULT_PARAMS, {
      force: true,
    }).recipes,
  };
  return { m, areas, doc: { ...emptyDoc(DEFAULT_PARAMS), pal } };
}

const fingerprint = async (
  m: Awaited<ReturnType<typeof setup>>['m'],
  d: ProjectDoc,
) => {
  const assignments = m.usedExtruders.map((e) =>
    assignmentFor(e, d.pal.recipes[e]),
  );
  const zip = await JSZip.loadAsync(await exportP3C(m, assignments));
  const hash = createHash('sha256');
  for (const name of Object.keys(zip.files).sort())
    hash.update(name).update(await zip.files[name].async('uint8array'));
  return {
    predicted: assignments.map((a) => a.previewHex),
    exportSha: hash.digest('hex'),
  };
};

describe('palette edits on the project history', () => {
  it('undo-all and redo-all give the original predictions and export bytes, with no solver call', async () => {
    const { m, areas, doc } = await setup();
    for (const seed of [11, 12, 13]) {
      const rnd = mulberry32(seed);
      const h = createProjectHistory(doc);
      const prints = [await fingerprint(m, h.state)];
      const solves = vi.mocked(palette.solve);
      const edit = (label: string, pal: palette.PaletteState) =>
        h.commit(
          {
            ...h.state,
            pal: {
              ...pal,
              recipes: palette.solve(pal, areas, DEFAULT_PARAMS).recipes,
            },
          },
          label,
        );
      for (let i = 0; i < 6; i++) {
        const groups = palette.buildGroups(h.state.pal, areas);
        const g = groups[Math.floor(rnd() * groups.length)];
        const r = rnd();
        if (r < 0.4)
          edit(
            'Change colour',
            palette.editTarget(
              h.state.pal,
              g.members,
              HEXES[Math.floor(rnd() * HEXES.length)],
            ),
          );
        else if (r < 0.7)
          edit('Lock mix', palette.toggleLock(h.state.pal, groups, g.id));
        else {
          const size = Math.floor(rnd() * 3);
          edit('Palette size', {
            ...h.state.pal,
            size,
            recipes: palette.solve(
              { ...h.state.pal, size },
              areas,
              DEFAULT_PARAMS,
              { force: true },
            ).recipes,
          });
        }
        prints.push(await fingerprint(m, h.state));
      }
      expect(h.canUndo).toBe(true);
      solves.mockClear();
      const back: ProjectDoc[] = [h.state];
      while (h.undo()) back.push(h.state);
      const fwd: ProjectDoc[] = [h.state];
      while (h.redo()) fwd.push(h.state);
      expect(solves).not.toHaveBeenCalled();
      const states = [...back].reverse();
      expect(fwd.length).toBe(states.length);
      for (let k = 0; k < states.length; k++) {
        expect(await fingerprint(m, states[k])).toEqual(
          await fingerprint(m, fwd[k]),
        );
      }
      expect(states.length).toBeLessThanOrEqual(prints.length);
      expect(await fingerprint(m, states[0])).toEqual(prints[0]);
      expect(await fingerprint(m, fwd[fwd.length - 1])).toEqual(
        prints[prints.length - 1],
      );
    }
  }, 120000);
});
