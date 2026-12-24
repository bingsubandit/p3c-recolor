// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import './setup';

const reload = vi.hoisted(() => ({ done: () => {} }));
vi.mock('../../src/lib/userState/clear', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/userState/clear')>()),
  readiness: () => Promise.resolve('ok'),
  snapshot: () => Promise.resolve({ at: '', ls: {}, idb: {} }),
  backup: () => Promise.resolve(null),
  hasUserData: () => true,
  clearSetup: () => Promise.resolve(true),
}));
vi.mock('../../src/lib/userState/runtime', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/userState/runtime')>()),
  reloadStores: () => new Promise<void>((r) => (reload.done = r)),
}));

import { useClearSetup } from '../../src/components/ClearSetup';

const cleared = vi.fn();
function Harness() {
  const clear = useClearSetup({
    modelName: null,
    onSave: () => Promise.resolve(true),
    onStart: () => {},
    onCleared: cleared,
    onRestored: () => {},
    onError: () => {},
  });
  return (
    <>
      <button type="button" onClick={clear.ask}>
        ask
      </button>
      {clear.dialogs}
    </>
  );
}

describe('clearing the setup', () => {
  // a dialog is modal: while it is open Ctrl+Z is not the history's, which would miss the clear
  it('keeps its dialog until the app can take the clear back', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'ask' }));
    const go = await screen.findByRole('button', { name: 'Clear' });
    await vi.waitFor(() => expect(go).toBeEnabled());
    await user.click(go);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(cleared).not.toHaveBeenCalled();
    await act(async () => reload.done());
    expect(cleared).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
