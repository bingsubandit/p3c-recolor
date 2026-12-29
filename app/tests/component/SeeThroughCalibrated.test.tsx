// @vitest-environment jsdom
// A solid see-through part with a set calibrated just now: the swatch is the solid-part rule on the fitted optics, and
// the freshly baked table holds its hollow and over-dark values.
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '../helpers/oldTable';
import { useSeeThrough } from '../../src/hooks/useSeeThrough';
import { darkHex } from '../../src/lib/calibratedDark';
import { bakeFitted } from '../../src/lib/calibration/fit';
import * as Cal from '../../src/lib/calibration/store';
import {
  BUILTIN_SET,
  seeThroughBake,
  type FilamentSet,
} from '../../src/lib/filaments';
import { coveringOptics, quickOptics } from '../../src/lib/previewOptics';
import * as Sets from '../../src/lib/sets';
import type { LoadedModel } from '../../src/lib/types';

const [C, , , , W] = BUILTIN_SET.filaments;
const SET: FilamentSet = {
  id: 'see',
  name: 'see',
  filaments: [
    // TD 100: at the solid's TD of 6 the 10 mm cube would hide what is behind it
    { ...C, td: 100, transparency: { kind: 'tinted' as const } },
    W,
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};

/** a closed 10 mm cube painted by extruder 1 */
function cube(): LoadedModel {
  const faces = [
    '021 032',
    '456 467',
    '015 054',
    '126 165',
    '237 276',
    '304 347',
  ];
  const v = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [
    (i + 1) & 2 ? 10 : 0,
    i & 2 ? 10 : 0,
    i & 4 ? 10 : 0,
  ]);
  const tris = faces.flatMap((f) => f.split(' '));
  return {
    positions: Float32Array.from(
      tris.flatMap((t) => [...t].flatMap((i) => v[+i])),
    ),
    states: new Uint16Array(tris.length).fill(1),
    partIds: new Uint32Array(tris.length),
    usedExtruders: [1],
  } as unknown as LoadedModel;
}

const solo = { slots: [1], ratios: [1] };
const input = (optics: unknown) => ({
  objects: [{ model: cube(), colours: { 1: 1 } }],
  stale: false,
  groups: [
    {
      id: 1,
      members: [1],
      target: '#1e90d0',
      area: 600,
      locked: false,
      custom: false,
    },
  ],
  transparency: { 1: { kind: 'clear' as const } },
  fset: Sets.activeSet(),
  optics,
  calActive: true,
  seeFn: () => solo,
});

async function swatch(optics: unknown) {
  const props = input(optics);
  const { result, unmount } = renderHook(() => useSeeThrough(props));
  await waitFor(
    () => expect(result.current.seeInfo.get(1)?.dark).toBeDefined(),
    { timeout: 60_000 },
  );
  const { hex, dark } = result.current.seeInfo.get(1)!;
  unmount();
  return { hex, dark };
}

describe('a solid see-through part with a freshly calibrated set', () => {
  it('shows the solid rule on the fitted optics, beside the new table', async () => {
    await Sets.saveSet(SET);
    const estimate = Sets.composeModel(Sets.activeSet());
    await Sets.recordFit(
      {
        ...estimate,
        filaments: estimate.filaments.map((f) => ({
          mut: [f.mut[0] * 2, f.mut[1] * 2, f.mut[2] * 2],
          // a thick scattering part's colour is its albedo's: the extinction alone would not show
          alb: [f.alb[0] * 0.9, f.alb[1] * 0.9, f.alb[2] * 0.9],
        })),
      },
      [0, 1],
    );
    const model = Sets.composeModel(Sets.activeSet());
    const table = await bakeFitted(model, Cal.currentTable(), {
      photons: 100,
      engine90: { photons: 100 },
      workers: 0,
      seeThrough: seeThroughBake(Sets.activeSet()),
    });
    await Cal.applyCalibration({
      model,
      table,
      meta: {
        fittedAt: new Date().toISOString(),
        identity: Sets.setIdentity(),
      },
    });
    const saved = await Cal.storedText();

    const fitted = await swatch(
      coveringOptics(Cal.currentModel(), Sets.activeSet()),
    );
    const before = await swatch(quickOptics(Sets.activeSet()));
    expect(fitted.hex).not.toBe(before.hex);
    expect(fitted.dark).not.toBe(fitted.hex);
    // the table's own value of the filament alone, hollow, is the baked one
    expect(table.recipes.find((r) => `${r.c}` === '1')?.dark).toBeDefined();
    expect(darkHex(solo)).toBeDefined();
    expect(await Cal.storedText()).toBe(saved);
  }, 90_000);
});
