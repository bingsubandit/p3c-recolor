// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import './setup';
import { fixtureFile } from './helpers';
import { WORK_TEST_TIMEOUT, modelShown } from '../helpers/awaitWork';

vi.setConfig({ testTimeout: WORK_TEST_TIMEOUT });

vi.mock('../../src/components/Viewer', () => ({ Viewer: () => null }));

async function loaded() {
  const user = userEvent.setup();
  const { container } = render(<App />);
  await user.upload(
    container.querySelector<HTMLInputElement>(
      'input[type="file"]:not([accept*="json"])',
    )!,
    fixtureFile('painted_cube.3mf'),
  );
  await modelShown();
  return { user, container };
}

/** every control of the frame that opens something that floats */
const POPUPS: [role: string, name: RegExp][] = [
  ['menuitem', /^File$/],
  ['menuitem', /^Edit$/],
  ['menuitem', /^View$/],
  ['menuitem', /^Calibrate$/],
  ['menuitem', /^Help$/],
  ['button', /^Setup: /],
  ['button', /^Print summary/],
  ['button', /^Lighting:/],
  ['button', /^Rotate$/],
  ['button', /^Sort colours/],
  ['button', /^Palette settings$/],
];

const get = ([role, name]: [string, RegExp]) =>
  screen.getByRole(role, { name });
const expanded = () =>
  POPUPS.filter((p) => get(p).getAttribute('aria-expanded') === 'true').map(
    (p) => p[1].source,
  );

describe('open and closed state', () => {
  it('each control says whether it is open, and opening one closes the others', async () => {
    const { user } = await loaded();
    expect(expanded()).toEqual([]);
    for (const p of POPUPS) {
      await user.click(get(p));
      expect(get(p), p[1].source).toHaveAttribute('aria-expanded', 'true');
      expect(expanded(), p[1].source).toEqual([p[1].source]);
    }
    const last = POPUPS[POPUPS.length - 1];
    await user.click(get(last));
    expect(expanded()).toEqual([]);
  });

  it('a control with a chevron turns it from the button state alone', async () => {
    await loaded();
    for (const p of [POPUPS[5], POPUPS[6]])
      expect(
        get(p).querySelector(':scope > .ic.flip'),
        p[1].source,
      ).not.toBeNull();
  });

  it('a menu inside Setup keeps Setup open', async () => {
    const { user } = await loaded();
    await user.click(screen.getByRole('button', { name: /^Setup: / }));
    const manage = screen.getByRole('button', { name: /^Manage/ });
    expect(manage).toHaveAttribute('aria-expanded', 'false');
    await user.click(manage);
    expect(manage).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Setup' })).toBeInTheDocument();
  });
});
