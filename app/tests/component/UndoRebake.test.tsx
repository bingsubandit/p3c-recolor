// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import './setup';
import { blobBytes, captureDownloads, fixtureFile } from './helpers';

vi.mock('../../src/components/Viewer', () => ({
  Viewer: () => <div data-testid="viewer" />,
}));

// jsdom has no Worker, so the engine runs for the sloped faces of a custom set (lib/topRecipe.ts; in the browser they
// run in workers) would hold the test's only thread for most of its time. They run at the photon budget this test
// gives the estimate.
vi.mock('../../src/lib/slopePair', async () => {
  const { SLOPE_ANGLES, staircaseGeometry } =
    await import('../../src/lib/flatTopColour');
  const { predictObs } = await import('../../src/lib/lightmodel/v2/predict');
  const slopePair: typeof import('../../src/lib/slopePair').slopePair = (
    model,
    { recipe, side },
  ) => {
    const ref = {
      comps: recipe.slots.map((x) => x - 1),
      ratios: recipe.ratios,
      ...(side === 'under' ? { fromBelow: true } : {}),
    };
    const at = (angle: number) =>
      predictObs(model, ref, staircaseGeometry(model, recipe, side, angle), {
        photons: 200,
        seed: 7,
      }).value;
    return [at(SLOPE_ANGLES[0]), at(SLOPE_ANGLES[1])];
  };
  return { slopePair };
});

/** The estimate of an edited set is built by `buildSetTable`; a test holds it here and lets it go when it chooses. */
const hold = vi.hoisted(() => ({
  gate: null as Promise<void> | null,
  started: 0,
}));
vi.mock('../../src/lib/filaments', async (orig) => {
  const m = await orig<typeof import('../../src/lib/filaments')>();
  return {
    ...m,
    buildSetTable: async (...a: Parameters<typeof m.buildSetTable>) => {
      hold.started++;
      if (hold.gate) await hold.gate;
      return m.buildSetTable(...a);
    },
  };
});

import App from '../../src/App';
import * as Sets from '../../src/lib/sets';

beforeAll(() => installNodeImageDecoder());
beforeEach(() => {
  window.history.pushState({}, '', '/');
  hold.gate = null;
  hold.started = 0;
  Sets.configureEstimate({
    auto: true,
    delayMs: 0,
    options: { photons: 200, workers: 0 },
  });
});
afterEach(async () => {
  Sets.configureEstimate({ auto: false, delayMs: 1500, options: {} });
  await Sets.resetSetupForTests();
});

const cmy = {
  id: 'cmy-rebake',
  name: 'CMY',
  filaments: [
    ['Cyan', '#0086D6'],
    ['Magenta', '#EC008C'],
    ['Yellow', '#F4EE2A'],
  ].map(([name, hex], i) => ({ slot: i + 1, name, hex, td: 3 })),
};
const settled = () => waitFor(() => expect(Sets.isApplyingSetup()).toBe(false));
const idle = () =>
  waitFor(
    () => {
      expect(Sets.getRebake()).toBeNull();
      expect(Sets.getEstimateState()).toBe('finished');
    },
    { timeout: 60_000 },
  );
const hexOf = () => Sets.activeSet().filaments[0].hex.toLowerCase();
const tip = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('data-tip');

/** A custom set with a finished estimate and a model open; returns what undo would take back before the edit. */
async function start() {
  const user = userEvent.setup();
  const r = render(<App />);
  await user.upload(
    r.container.querySelector(
      'input[type="file"]:not([accept*="json"])',
    ) as HTMLInputElement,
    fixtureFile('painted_cube.3mf'),
  );
  await screen.findByRole('heading', { name: 'Palette' });
  await act(() => Sets.saveSet(cmy));
  await settled();
  await idle();
  return { user, ...r, undoBefore: tip('Undo') };
}

const edit = () =>
  act(() =>
    Sets.editActiveSet((fs) =>
      fs.map((f, i) => (i === 0 ? { ...f, hex: '#00a0a0' } : f)),
    ),
  );

describe('undo of a filament edit while the estimate is baked again', () => {
  it('undo while the estimate runs is one step, the late result is dropped, and redo restores the edit', async () => {
    const { user, undoBefore } = await start();
    const original = hexOf();
    let release!: () => void;
    hold.gate = new Promise<void>((r) => (release = r));
    const started = hold.started;
    await edit();
    await settled();
    await waitFor(() => expect(hold.started).toBeGreaterThan(started));
    expect(hexOf()).toBe('#00a0a0');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await settled();
    expect(hexOf()).toBe(original);
    expect(tip('Undo')).toBe(undoBefore);
    await act(async () => {
      hold.gate = null;
      release();
    });
    await idle();
    // the late result neither changed the restored state nor added a step or cleared the redo step
    expect(hexOf()).toBe(original);
    expect(tip('Undo')).toBe(undoBefore);
    expect(tip('Redo')).toMatch(/^Redo Edit filaments/);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    await settled();
    await idle();
    expect(hexOf()).toBe('#00a0a0');
    expect(tip('Undo')).toMatch(/^Undo Edit filaments/);
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
  });

  it('undo after the estimate finished is one step too, and redo restores the edit', async () => {
    const { user, undoBefore } = await start();
    const original = hexOf();
    await edit();
    await settled();
    await idle();
    expect(hexOf()).toBe('#00a0a0');
    // the estimate's colours joined the edit's step: one Undo takes back both
    expect(tip('Undo')).toMatch(/^Undo Edit filaments/);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await settled();
    await idle();
    expect(hexOf()).toBe(original);
    expect(tip('Undo')).toBe(undoBefore);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    await settled();
    await idle();
    expect(hexOf()).toBe('#00a0a0');
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
  });
});

describe('filament sets: each action is one undo step, and undo does not solve again', () => {
  it('switching, renaming and deleting a set each take one Undo, and the late estimate adds nothing', async () => {
    const { user } = await start();
    const mine = Sets.activeSet().id;
    const started = hold.started;
    const stepOf = async (fn: () => Promise<unknown>, label: RegExp) => {
      const before = tip('Undo');
      await act(fn);
      await settled();
      await idle();
      expect(tip('Undo')).toMatch(label);
      await user.click(screen.getByRole('button', { name: 'Undo' }));
      await settled();
      await idle();
      // exactly one step was taken back
      expect(tip('Undo')).toBe(before);
    };
    await stepOf(() => Sets.selectSet('cmykw'), /^Undo Change filament set/);
    expect(Sets.activeSet().id).toBe(mine);
    await stepOf(
      () => Sets.renameSet(mine, 'Renamed'),
      /^Undo Rename filament set/,
    );
    expect(Sets.activeSet().name).toBe('CMY');
    await stepOf(() => Sets.deleteSet(mine), /^Undo Delete filament set/);
    expect(Sets.activeSet().id).toBe(mine);
    // none of this baked an estimate again: the sets were already estimated
    expect(hold.started).toBe(started);
  });
});

/** Every mix of the exported project: what it is made of and in which shares. */
async function exportedMixes(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
  const download = await screen.findByRole('button', {
    name: /^Download 3MF: /,
  });
  await waitFor(() => expect(download).toBeEnabled(), { timeout: 20_000 });
  const dl = captureDownloads();
  await user.click(download);
  await waitFor(() => expect(dl.saved).toHaveLength(1));
  const zip = await JSZip.loadAsync(await blobBytes(dl.saved[0].blob));
  const cfg = JSON.parse(
    await zip.file('Metadata/project_settings.config')!.async('string'),
  ) as {
    filament_mixed_components: string[];
    filament_mixed_sublayer_ratios: string[];
  };
  return cfg.filament_mixed_components.map(
    (c, i) => `${c} ${cfg.filament_mixed_sublayer_ratios[i]}`,
  );
}

const upload = (user: ReturnType<typeof userEvent.setup>, root: HTMLElement) =>
  user.upload(
    root.querySelector(
      'input[type="file"]:not([accept*="json"])',
    ) as HTMLInputElement,
    fixtureFile('painted_cube.3mf'),
  );
const closeModel = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('menuitem', { name: 'File' }));
  await user.click(screen.getByRole('menuitem', { name: /^Close model/ }));
};

describe('undo across a filament set change made outside this history', () => {
  it('solves the unlocked mixes of the older step again, for the set now in force', async () => {
    const { user, container } = await start();
    await closeModel(user);
    // another tab puts a different filament into the third slot
    const key = 'p3c-recolor.setup.v1';
    const stored = JSON.parse(localStorage.getItem(key)!);
    Object.assign(stored.sets[0].filaments[2], {
      name: 'Red',
      hex: '#D4213D',
    });
    localStorage.setItem(key, JSON.stringify(stored));
    await act(() => Sets.syncFromOtherTab(key));
    await settled();
    await idle();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByRole('heading', { name: 'Palette' });
    await settled();
    await idle();
    const undone = await exportedMixes(user);
    // the same model opened afresh is solved for the set in force
    await closeModel(user);
    await upload(user, container);
    await screen.findByRole('heading', { name: 'Palette' });
    await settled();
    await idle();
    expect(undone).toEqual(await exportedMixes(user));
  });
});
