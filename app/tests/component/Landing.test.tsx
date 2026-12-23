// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { builtinModel } from '../fixtures/historical/ownerFit';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import { applyTableOfFits } from '../helpers/calTable';
import './setup';
import { fixtureFile } from './helpers';

vi.mock('../../src/components/Viewer', () => ({
  Viewer: () => <div data-testid="viewer" />,
}));

import App from '../../src/App';
import * as Sets from '../../src/lib/sets';
import { KEYS } from '../../src/lib/state/storage';

beforeAll(() => installNodeImageDecoder());
beforeEach(async () => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  await Sets.resetSetupForTests();
});
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const guide = () => screen.queryByRole('region', { name: /First time here/ });
/** a browser that has been used before: any stored setup, here an empty one */
const returning = () =>
  localStorage.setItem(KEYS.setup, JSON.stringify({ printers: [], sets: [] }));

describe('landing: first visit', () => {
  it('shows the guide with the printer, the filaments pre-filled and the choices, not the status line', async () => {
    const user = userEvent.setup();
    render(<App />);
    const g = guide()!;
    expect(g).toBeInTheDocument();
    expect(screen.queryByTestId('set-line')).toBeNull();
    expect(within(g).getByText('Bambu Lab P3C')).toBeVisible();
    expect(within(g).getByText('Starter set')).toBeVisible();
    expect(within(g).getByText('Is this what you have?')).toBeVisible();
    // the filaments are named in one plain line, from the set itself
    expect(within(g).getByTestId('guide-filaments')).toHaveTextContent(
      'Snapmaker cyan, magenta, yellow · Overture black · Bambu white',
    );
    // print time and filament of the card come from the print estimate
    await waitFor(
      () =>
        expect(screen.getByTestId('guide-card-cost')).toHaveTextContent(
          /takes ≈ .+ (min|h) and uses ≈ .+ g of filament/,
        ),
      { timeout: 30_000 },
    );
    expect(
      within(g).getByRole('button', { name: 'Use estimates for now' }),
    ).toBeVisible();
    expect(
      within(g).getByRole('button', { name: 'Load my setup…' }),
    ).toBeVisible();
    // the filaments are named once: no chips
    expect(document.querySelector('.ui-empty .chips')).toBeNull();
    await user.click(within(g).getByRole('button', { name: 'Yes' }));
    expect(within(g).getByRole('button', { name: 'Yes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }, 60_000);

  it('Change… opens the printer and filament panel; Calibrate opens the calibration and ends the guide', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(
      within(guide()!).getAllByRole('button', { name: 'Change…' })[0],
    );
    expect(
      screen.getByRole('dialog', { name: 'Setup' }),
    ).toBeVisible();
    await user.keyboard('{Escape}');
    await user.click(
      within(guide()!).getByRole('button', { name: 'Calibrate' }),
    );
    expect(guide()).toBeNull();
    expect(screen.getByRole('dialog', { name: /alibrat/ })).toBeInTheDocument();
  }, 60_000);

  it('Use estimates for now leaves the guide for the status line, without an undo step', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(
      within(guide()!).getByRole('button', { name: 'Use estimates for now' }),
    );
    expect(guide()).toBeNull();
    expect(screen.getByTestId('set-line')).toHaveTextContent(
      'colours are estimates, and you can print with them',
    );
    // nothing to step back to: there are no undo buttons yet
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('never blocks opening a model: a file opens while the guide is showing', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    expect(guide()).toBeInTheDocument();
    await user.upload(
      container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      fixtureFile('painted_cube.3mf'),
    );
    await screen.findByRole('heading', { name: 'Palette' });
    expect(guide()).toBeNull();
  }, 60_000);

  it('Load my setup… opens the file chooser of the setup loader', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = screen.getByTestId('mysetup-file');
    const click = vi.spyOn(input, 'click');
    await user.click(
      within(guide()!).getByRole('button', { name: 'Load my setup…' }),
    );
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('stays after a reload that answered nothing, and is gone after a reload that followed an answer', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    expect(guide()).toBeInTheDocument();
    // the app's own first write is not an answer
    await waitFor(
      () => expect(localStorage.getItem(KEYS.userState)).not.toBeNull(),
      { timeout: 10_000 },
    );
    first.unmount();
    const second = render(<App />);
    expect(guide()).toBeInTheDocument();
    await user.click(
      within(guide()!).getByRole('button', { name: 'Use estimates for now' }),
    );
    second.unmount();
    render(<App />);
    expect(guide()).toBeNull();
    expect(screen.getByTestId('set-line')).toBeInTheDocument();
  }, 60_000);

  it('is gone on the next start once a model was opened', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    await user.upload(
      first.container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      fixtureFile('painted_cube.3mf'),
    );
    await screen.findByRole('heading', { name: 'Palette' });
    await waitFor(() => expect(localStorage.getItem(KEYS.guide)).toBe('done'));
    first.unmount();
    window.localStorage.removeItem(KEYS.session);
    render(<App />);
    expect(guide()).toBeNull();
  }, 60_000);

  it('is not given to a browser that stored something before the guide existed', () => {
    returning();
    render(<App />);
    expect(guide()).toBeNull();
    expect(localStorage.getItem(KEYS.guide)).toBeNull();
  });

  it('is gone once the browser has stored anything of the user', () => {
    returning();
    render(<App />);
    expect(guide()).toBeNull();
    expect(screen.getByTestId('set-line')).toBeInTheDocument();
  });

  it('is gone once a setup exists: a set of your own', async () => {
    render(<App />);
    expect(guide()).toBeInTheDocument();
    await Sets.saveSet({
      id: 'mine',
      name: 'My filaments',
      filaments: [
        ['Cyan', '#0086D6'],
        ['Magenta', '#EC008C'],
        ['Yellow', '#F4EE2A'],
      ].map(([name, hex], i) => ({ slot: i + 1, name, hex, td: 3 })),
    });
    await waitFor(() => expect(guide()).toBeNull());
    expect(screen.getByTestId('set-line')).toHaveTextContent('My filaments');
  });
});

describe('landing: returning visitor', () => {
  it('everything calibrated: printer, set and date, with Change… and no Calibrate', async () => {
    returning();
    await Sets.recordFit(builtinModel());
    await applyTableOfFits();
    render(<App />);
    const line = await screen.findByTestId('set-line');
    expect(line).toHaveAttribute('data-state', 'calibrated');
    expect(line).toHaveTextContent(
      /^P3C · Starter set · calibrated( \d{4}-\d{2}-\d{2})? Change…$/,
    );
    expect(
      within(line).queryByRole('button', { name: 'Calibrate' }),
    ).toBeNull();
    // one source of truth: the chip says the same
    expect(screen.getByTestId('setup-state')).toHaveTextContent(/Calibrated/);
  });

  it('some filaments calibrated: says how many and offers Calibrate', async () => {
    returning();
    await Sets.recordFit(builtinModel(), [0, 1, 2, 3]);
    await applyTableOfFits();
    render(<App />);
    const line = await screen.findByTestId('set-line');
    expect(line).toHaveAttribute('data-state', 'partial');
    expect(line).toHaveTextContent(
      'P3C · Starter set · 4 of 5 filaments calibrated',
    );
    const user = userEvent.setup();
    await user.click(within(line).getByRole('button', { name: 'Calibrate' }));
    expect(screen.getByRole('dialog', { name: /alibrat/ })).toBeInTheDocument();
  });

  it('nothing calibrated: says the colours are estimates and that printing with them works', () => {
    returning();
    render(<App />);
    const line = screen.getByTestId('set-line');
    expect(line).toHaveAttribute('data-state', 'estimate');
    expect(line).toHaveTextContent(
      'P3C · Starter set · colours are estimates, and you can print with them',
    );
    expect(
      within(line).getByRole('button', { name: 'Calibrate' }),
    ).toBeVisible();
  });
});
