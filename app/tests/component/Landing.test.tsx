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
import { WORK_TEST_TIMEOUT, modelShown } from '../helpers/awaitWork';

vi.setConfig({ testTimeout: WORK_TEST_TIMEOUT });

beforeAll(() => installNodeImageDecoder());
beforeEach(async () => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  await Sets.resetSetupForTests();
});
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const card = () => screen.getByRole('region', { name: 'Your setup' });
const button = (name: string | RegExp) =>
  within(card()).queryByRole('button', { name });

describe('landing: nothing of the user stored', () => {
  it('shows the set, the printer and that it is an estimate, without a list of filaments, and what the card costs', async () => {
    render(<App />);
    expect(card()).toHaveAttribute('data-state', 'estimate');
    expect(within(card()).getByText('CMYKW')).toBeVisible();
    expect(within(card()).getByText('P3C')).toBeVisible();
    expect(within(card()).getByText('Estimate')).toBeVisible();
    expect(card()).not.toHaveTextContent(/cyan|magenta|yellow/i);
    await waitFor(
      () =>
        expect(screen.getByTestId('card-cost')).toHaveTextContent(
          /≈ .+ (min|h).*≈ .+ g/,
        ),
      { timeout: 30_000 },
    );
  });

  it('Change… opens Setup, Calibrate the calibration, Load setup file… the file chooser', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = screen.getByTestId('mysetup-file');
    const click = vi.spyOn(input, 'click');
    await user.click(button('Load setup file…')!);
    expect(click).toHaveBeenCalledTimes(1);
    await user.click(button('Change…')!);
    expect(screen.getByRole('dialog', { name: 'Setup' })).toBeVisible();
    await user.keyboard('{Escape}');
    await user.click(button(/^Calibrate/)!);
    expect(screen.getByRole('dialog', { name: /alibrat/ })).toBeInTheDocument();
  });

  it('a file opens straight from the start page', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.upload(
      container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      fixtureFile('painted_cube.3mf'),
    );
    await modelShown();
    expect(screen.queryByRole('region', { name: 'Your setup' })).toBeNull();
  });

  it('stops offering to load a file once a set of your own exists, and names that set', async () => {
    render(<App />);
    expect(button('Load setup file…')).not.toBeNull();
    await Sets.saveSet({
      id: 'mine',
      name: 'My filaments',
      filaments: [
        ['Cyan', '#0086D6'],
        ['Magenta', '#EC008C'],
        ['Yellow', '#F4EE2A'],
      ].map(([name, hex], i) => ({ slot: i + 1, name, hex, td: 3 })),
    });
    await waitFor(() => expect(button('Load setup file…')).toBeNull());
    expect(within(card()).getByText('My filaments')).toBeVisible();
  });
});

describe('landing: a calibrated setup', () => {
  // the owner fit is of the old built-in spools
  beforeEach(async () => {
    await Sets.resetSetupForTests({ old: true });
  });
  it('everything calibrated: says so and offers no Calibrate', async () => {
    await Sets.recordFit(builtinModel());
    await applyTableOfFits();
    render(<App />);
    await waitFor(() =>
      expect(card()).toHaveAttribute('data-state', 'calibrated'),
    );
    expect(within(card()).getByText('Calibrated')).toBeVisible();
    expect(button(/^Calibrate/)).toBeNull();
    expect(screen.queryByTestId('card-cost')).toBeNull();
    // one source of truth: the chip says the same
    expect(screen.getByTestId('setup-state')).toHaveTextContent(/Calibrated/);
  });

  it('some filaments calibrated: says how many and offers Calibrate', async () => {
    await Sets.recordFit(builtinModel(), [0, 1, 2, 3]);
    await applyTableOfFits();
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() =>
      expect(within(card()).getByText('4 of 5 calibrated')).toBeVisible(),
    );
    await user.click(button(/^Calibrate/)!);
    expect(screen.getByRole('dialog', { name: /alibrat/ })).toBeInTheDocument();
  });
});
