// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import './setup';

vi.mock('../../src/components/Viewer', () => ({
  Viewer: () => <div data-testid="viewer" />,
}));
vi.mock('../../src/lib/slopePair', () => import('../helpers/quickSlopes'));

import App from '../../src/App';
import { OTHER_VERSION_MESSAGE } from '../../src/lib/oldData';
import * as Sets from '../../src/lib/sets';
import { KEYS } from '../../src/lib/state/storage';

/** A stored user state with a filament set of the user's own. */
const MIRROR = JSON.stringify({
  app: 'p3c-recolor',
  kind: 'user-state',
  version: 1,
  filaments: [
    { key: 'a|b', brand: 'a', colour: 'b', hex: '#112233', material: '' },
  ],
  loadouts: [{ id: 'mine', name: 'Mine', heads: ['a|b'] }],
});

afterEach(async () => {
  await Sets.resetSetupForTests();
  localStorage.clear();
});

describe('start over a setup of another version', () => {
  it.each([
    ['says nothing when the sets come back', MIRROR, 0],
    ['says it when they do not', null, 1],
  ])('%s', async (_name, mirror, said) => {
    localStorage.setItem(KEYS.setup, '{"sets":[]}');
    if (mirror) localStorage.setItem(KEYS.userState, mirror);
    render(<App />);
    if (mirror)
      await waitFor(() =>
        expect(Sets.allSets().map((s) => s.id)).toContain('mine'),
      );
    if (said)
      expect(
        await screen.findByText(OTHER_VERSION_MESSAGE),
      ).toBeInTheDocument();
    else expect(screen.queryByText(OTHER_VERSION_MESSAGE)).toBeNull();
  });
});
