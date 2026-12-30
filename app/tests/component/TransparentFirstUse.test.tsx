// @vitest-environment jsdom
// The first use of transparency: the Window example's glass starts transparent, and adding a transparent filament
// says where to use it. Nothing is ever set on a user's own part.
import { readFileSync } from 'node:fs';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import './setup';
import { fixtureFile } from './helpers';

// WebGL is not available in jsdom
vi.mock('../../src/components/Viewer', () => ({
  Viewer: (p: {
    objects: {
      seeThrough?: Record<number, number[]>;
      outline?: number[];
      targets?: Record<number, string>;
    }[];
  }) => (
    <div
      data-testid="viewer"
      data-seethrough={Object.keys(p.objects[0]?.seeThrough ?? {}).join()}
      data-outline={(p.objects[0]?.outline ?? []).join()}
      data-targets={JSON.stringify(p.objects[0]?.targets)}
    />
  ),
}));

import App from '../../src/App';
import * as Sets from '../../src/lib/sets';
import {
  WORK_TEST_TIMEOUT,
  exportDialog,
  modelShown,
} from '../helpers/awaitWork';

vi.setConfig({ testTimeout: WORK_TEST_TIMEOUT });

const windowFile = readFileSync('public/examples/window.3mf');

beforeEach(() => {
  window.history.pushState({}, '', '/');
  Sets.configureEstimate({ auto: false, options: {} });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(new Uint8Array(windowFile))),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await Sets.resetSetupForTests();
});

type User = ReturnType<typeof userEvent.setup>;

const seen = () => screen.getByTestId('viewer').getAttribute('data-seethrough');
const note = () => screen.queryByTestId('transparent-added');

async function openWindow() {
  const user = userEvent.setup();
  const r = render(<App />);
  await user.click(screen.getByRole('button', { name: 'Window' }));
  await modelShown();
  return { user, ...r };
}

async function openOwn(file: string) {
  const user = userEvent.setup();
  const r = render(<App />);
  await user.upload(
    r.container.querySelector(
      'input[type="file"]:not([accept*="json"])',
    ) as HTMLInputElement,
    fixtureFile(file),
  );
  await modelShown();
  return { user, ...r };
}

async function addClear(user: User) {
  await user.click(screen.getByTestId('setup-chip'));
  const n = Sets.activeSet().filaments.length;
  await user.click(screen.getByRole('button', { name: 'Add filament' }));
  await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(n + 1));
  await user.click(screen.getByRole('button', { name: 'Custom filament…' }));
  await user.type(screen.getByLabelText('Filament name'), 'Glass');
  fireEvent.change(screen.getByLabelText('Filament colour'), {
    target: { value: '#f4f4f4' },
  });
  await user.click(screen.getByLabelText('Filament transparent'));
  await user.click(
    within(
      screen.getByRole('dialog', { name: /^Filament for slot/ }),
    ).getByRole('button', { name: 'Save' }),
  );
  await waitFor(() =>
    expect(Sets.activeSet().filaments[n].transparency).toBeDefined(),
  );
}

describe('the Window example', () => {
  it('has transparent glass: opaque with a warning until there is a transparent filament, then see-through', async () => {
    const { user } = await openWindow();
    // frame and glass are solid parts; neither shows anything through yet: the glass says what it was to
    expect(
      screen.getAllByRole('img', { name: 'Transparency 0 percent' }),
    ).toHaveLength(1);
    expect(
      screen.getByRole('img', {
        name: 'Transparency 80 percent wanted, print reaches 0 percent',
      }),
    ).toBeInTheDocument();
    expect(seen()).toBe('');
    await user.click(screen.getByRole('button', { name: /^Export 3MF/ }));
    const dlg = await exportDialog();
    expect(
      within(dlg).getByTestId('warning-see-through-opaque'),
    ).toHaveTextContent('prints opaque');
    await user.keyboard('{Escape}');
    await addClear(user);
    await waitFor(() => expect(seen()).toBe('2'), { timeout: 10_000 });
    // the glass is set already: nothing to point at
    expect(note()).toBeNull();
    // the swatch and the percentage come from the same mix
    const shown = screen
      .getAllByRole('img', { name: /^Transparency [1-9]\d* percent$/ })
      .map((x) => x.textContent);
    expect(shown).toHaveLength(1);
  });
});

describe('the Model view of the Window example', () => {
  it('outlines the wanted glass without a transparent filament, fades for the frame, and takes edited colours', async () => {
    const { user, container } = await openWindow();
    const viewer = () => screen.getByTestId('viewer');
    const rows = () => container.querySelectorAll('.palette .rowhead');
    await user.click(rows()[1]);
    expect(viewer().getAttribute('data-outline')).toBe('2');
    await user.click(rows()[0]);
    expect(viewer().getAttribute('data-outline')).toBe('');
    // the frame is opaque: its edited colour is what the Model view gets
    const field = screen.getByLabelText('Colour to match, hex');
    await user.clear(field);
    await user.type(field, '#20A040{Enter}');
    await waitFor(() =>
      expect(
        JSON.parse(viewer().getAttribute('data-targets')!)[1].toUpperCase(),
      ).toBe('#20A040'),
    );
  });
});

describe('after a transparent filament is added', () => {
  it('points to the solid parts of an own model and sets nothing on them', async () => {
    const { user, container } = await openOwn('unpainted_cube.3mf');
    expect(note()).toBeNull();
    await addClear(user);
    expect(note()).toHaveTextContent(
      "Clear added. Set a part's transparency to use it.",
    );
    expect(seen()).toBe('');
    expect(
      screen.queryByRole('img', { name: /^Transparency [1-9]\d* percent$/ }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show parts' }));
    expect(note()).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Setup' })).toBeNull();
    expect(container.querySelector('.row.marked')).toHaveTextContent(
      'solid part',
    );
    await user.click(container.querySelector('.rowhead')!);
    expect(container.querySelector('.row.marked')).toBeNull();
    expect(screen.getByRole('slider', { name: 'Transparency' })).toHaveValue(
      '0',
    );
  });

  it('says so when the model has no part that can be transparent', async () => {
    const { user } = await openOwn('painted_cube.3mf');
    await addClear(user);
    expect(note()).toHaveTextContent(
      'This model has no part that can be transparent.',
    );
    expect(screen.queryByRole('button', { name: 'Show parts' })).toBeNull();
  });

  it('says nothing with no model open', async () => {
    const user = userEvent.setup();
    render(<App />);
    await addClear(user);
    expect(note()).toBeNull();
  });
});
