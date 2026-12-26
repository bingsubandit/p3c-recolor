// @vitest-environment jsdom
// Opening a model while it is read in a worker: the last file asked for wins, Cancel keeps what is open, and a
// broken file says so.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import './setup';
import { fakeWorkers } from '../../src/lib/load/fakeWorkers';
import { setLoadWorkers } from '../../src/lib/load/run';
import { fixtureFile } from './helpers';

vi.mock('../../src/components/Viewer', () => ({
  Viewer: () => <div data-testid="viewer" />,
}));

import App from '../../src/App';

const fake = fakeWorkers();
beforeAll(() => setLoadWorkers(fake.workers));
afterAll(() => setLoadWorkers(null));

function open() {
  const r = render(<App />);
  const input = () =>
    r.container.querySelector(
      'input[type="file"]:not([accept*="json"])',
    ) as HTMLInputElement;
  return {
    ...r,
    user: userEvent.setup(),
    /** pick a file, also while another is being read */
    pick: (f: File) => fireEvent.change(input(), { target: { files: [f] } }),
    rows: () => r.container.querySelectorAll('.palette .row').length,
  };
}
const started = async (n: number) => {
  await waitFor(() => expect(fake.all.length).toBe(n), { timeout: 10_000 });
  return fake.all[n - 1];
};

describe('opening a model read in a worker', () => {
  it('a second open ends the first, which never shows', async () => {
    const app = open();
    fake.hold(true);
    const n = fake.all.length;
    app.pick(fixtureFile('unpainted_cube.3mf'));
    const first = await started(n + 1);
    app.pick(fixtureFile('painted_cube.3mf'));
    const second = await started(n + 2);
    expect(first.terminated).toBe(true);
    second.release();
    await waitFor(() => expect(app.rows()).toBe(3), { timeout: 10_000 });
    first.release();
    await new Promise((r) => setTimeout(r, 100));
    expect(app.rows()).toBe(3);
    fake.hold(false);
  });

  it('Cancel stops the read and the empty page stays', async () => {
    const app = open();
    fake.hold(true);
    const n = fake.all.length;
    app.pick(fixtureFile('painted_cube.3mf'));
    const read = await started(n + 1);
    await app.user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(read.terminated).toBe(true);
    await screen.findByRole('heading', { name: 'Drop a model to start' });
    expect(app.rows()).toBe(0);
    fake.hold(false);
    app.pick(fixtureFile('painted_cube.3mf'));
    await waitFor(() => expect(app.rows()).toBe(3), { timeout: 10_000 });
  });

  it('says that a broken file could not be read', async () => {
    const app = open();
    app.pick(new File(['not a zip'], 'broken.3mf'));
    await screen.findByText('broken.3mf could not be read', undefined, {
      timeout: 10_000,
    });
    expect(app.rows()).toBe(0);
  });
});
