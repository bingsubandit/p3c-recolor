// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MenuBar, type MenuDef } from '../../src/components/MenuBar';
import './setup';

function setup() {
  const onOpen = vi.fn();
  const onExport = vi.fn();
  const onSee = vi.fn();
  const menus: MenuDef[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        { id: 'open', label: 'Open model…', onSelect: onOpen },
        {
          id: 'export',
          label: 'Export 3MF…',
          disabled: true,
          onSelect: onExport,
        },
        { kind: 'sep', id: 's' },
        {
          id: 'see',
          label: 'See-through parts',
          checked: true,
          onSelect: onSee,
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [{ id: 'reopt', label: 'Re-optimize all', onSelect: vi.fn() }],
    },
    {
      id: 'help',
      label: 'Help',
      items: [{ id: 'c', label: 'Credits', onSelect: vi.fn() }],
    },
  ];
  const user = userEvent.setup();
  render(<MenuBar menus={menus} />);
  return { user, onOpen, onExport, onSee };
}

describe('MenuBar', () => {
  it('opens a menu on click, fires the action and closes', async () => {
    const { user, onOpen } = setup();
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    const menu = screen.getByRole('menu', { name: 'File' });
    await user.click(
      within(menu).getByRole('menuitem', { name: 'Open model…' }),
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a disabled item does not fire and keeps the menu open; a toggle exposes its state', async () => {
    const { user, onExport } = setup();
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    const exp = screen.getByRole('menuitem', { name: 'Export 3MF…' });
    expect(exp).toHaveAttribute('aria-disabled', 'true');
    await user.click(exp);
    expect(onExport).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'See-through parts' }),
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('keyboard: Down opens and focuses the first item, arrows move, Enter fires, Escape returns focus', async () => {
    const { user, onOpen } = setup();
    screen.getByRole('menuitem', { name: 'File' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Open model…' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Export 3MF…' })).toHaveFocus();
    await user.keyboard('{ArrowDown}'); // wraps past the separator to the toggle
    expect(screen.getByRole('menuitemcheckbox')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Open model…' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitemcheckbox')).toHaveFocus();
    await user.keyboard('{Home}');
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();

    await user.keyboard('{ArrowDown}');
    screen.getByRole('menuitem', { name: 'File' }).focus();
    await user.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'File' })).toHaveFocus();
  });

  it('keyboard: Left/Right move between menus and keep the menu open', async () => {
    const { user } = setup();
    screen.getByRole('menuitem', { name: 'File' }).focus();
    await user.keyboard('{ArrowDown}{ArrowRight}');
    expect(screen.getByRole('menu', { name: 'Edit' })).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'Re-optimize all' }),
    ).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('menu', { name: 'Help' })).toBeInTheDocument();
  });

  it('closes on an outside click and on Tab', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.keyboard('{ArrowDown}{Tab}');
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
