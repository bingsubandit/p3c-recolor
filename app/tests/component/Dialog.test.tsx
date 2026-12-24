// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { expect, it, vi } from 'vitest';
import { Button, Dialog } from '../../src/ui';

it('a dialog keeps Tab and Shift+Tab inside itself', async () => {
  const user = userEvent.setup();
  render(
    <>
      <Button>Behind</Button>
      <Dialog title="Ask" onClose={vi.fn()}>
        <Button>Yes</Button>
      </Dialog>
    </>,
  );
  const close = screen.getByRole('button', { name: 'Close' });
  const yes = screen.getByRole('button', { name: 'Yes' });
  await user.tab({ shift: true });
  expect(yes).toHaveFocus();
  await user.tab();
  expect(close).toHaveFocus();
  await user.tab();
  expect(yes).toHaveFocus();
});
