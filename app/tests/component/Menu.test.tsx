// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Menu, type MenuEntry } from '../../src/components/Menu';
import './setup';

function setup() {
  const onOpen = vi.fn();
  const onExport = vi.fn();
  const items: MenuEntry[] = [
    { id: 'open', label: 'Open model…', onSelect: onOpen },
    { id: 'export', label: 'Export', disabled: true, onSelect: onExport },
    { kind: 'sep', id: 's' },
    { id: 'c', label: 'Credits', onSelect: vi.fn() },
  ];
  const user = userEvent.setup();
  render(
    <Menu label="More" items={items}>
      ...
    </Menu>,
  );
  const button = screen.getByRole('button', { name: 'More' });
  return { user, onOpen, onExport, button };
}
const item = (name: string) => screen.getByRole('menuitem', { name });

describe('Menu', () => {
  it('opens on click, fires the action and closes', async () => {
    const { user, onOpen, button } = setup();
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'More' });
    await user.click(
      within(menu).getByRole('menuitem', { name: 'Open model…' }),
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a disabled item does not fire and keeps the menu open', async () => {
    const { user, onExport, button } = setup();
    await user.click(button);
    expect(item('Export')).toHaveAttribute('aria-disabled', 'true');
    await user.click(item('Export'));
    expect(onExport).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('keyboard: Down opens on the first item, arrows wrap past separators, Enter fires, Escape returns focus', async () => {
    const { user, onOpen, button } = setup();
    button.focus();
    await user.keyboard('{ArrowDown}');
    expect(item('Open model…')).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(item('Credits')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(item('Open model…')).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(item('Credits')).toHaveFocus();
    await user.keyboard('{Home}{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();

    button.focus();
    await user.keyboard('{ArrowUp}');
    expect(item('Credits')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('closes on an outside click and on Tab', async () => {
    const { user, button } = setup();
    await user.click(button);
    await user.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    button.focus();
    await user.keyboard('{ArrowDown}{Tab}');
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
