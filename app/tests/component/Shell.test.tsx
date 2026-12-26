// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmptyState } from '../../src/components/EmptyState';
import { StageRail, ViewSwitch } from '../../src/components/StageTools';
import { TopBar } from '../../src/components/TopBar';
import './setup';

describe('TopBar', () => {
  const props = () => ({
    modelName: 'cube' as string | null,
    menus: [
      { id: 'file', label: 'File', items: [] },
      { id: 'help', label: 'Help', items: [] },
    ],
    chip: <button>chip</button>,
    history: {
      canUndo: false,
      canRedo: false,
      undoLabel: null as string | null,
      redoLabel: null,
      onUndo: vi.fn(),
      onRedo: vi.fn(),
    },
    onOpen: vi.fn(),
    exportButton: { disabled: false, tip: 'Save it', onExport: vi.fn() },
  });

  it('names the model, and its controls fire their actions', async () => {
    const user = userEvent.setup();
    const p = props();
    render(<TopBar {...p} />);
    expect(screen.getByTestId('model-name')).toHaveTextContent('cube');
    expect(
      within(screen.getByRole('menubar', { name: 'Menu' }))
        .getAllByRole('menuitem')
        .map((b) => b.textContent),
    ).toEqual(['File', 'Help']);
    await user.click(screen.getByRole('button', { name: 'Open model' }));
    await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
    expect(p.onOpen).toHaveBeenCalled();
    expect(p.exportButton.onExport).toHaveBeenCalled();
  });

  it('undo and redo are disabled with nothing to step to, and fire and name the step otherwise', async () => {
    const user = userEvent.setup();
    const p = props();
    const { rerender } = render(<TopBar {...p} />);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
    const h = {
      ...p.history,
      canUndo: true,
      canRedo: true,
      undoLabel: 'merge',
    };
    rerender(<TopBar {...p} history={h} />);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-step',
      'merge',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(h.onUndo).toHaveBeenCalledTimes(1);
    expect(h.onRedo).toHaveBeenCalledTimes(1);
  });

  it('without a model there is no model name and no Export; a disabled Export does nothing', async () => {
    const user = userEvent.setup();
    const p = props();
    const { rerender } = render(
      <TopBar {...p} modelName={null} history={null} exportButton={null} />,
    );
    expect(screen.queryByTestId('model-name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export 3MF' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    rerender(
      <TopBar {...p} exportButton={{ ...p.exportButton, disabled: true }} />,
    );
    await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
    expect(p.exportButton.onExport).not.toHaveBeenCalled();
  });
});

describe('stage tools', () => {
  const rail = () => {
    const orient = {
      on: false,
      rotated: false,
      onToggle: vi.fn(),
      onTurn: vi.fn(),
      onReset: vi.fn(),
    };
    const p = {
      onFit: vi.fn(),
      light: 'colour-true' as const,
      onLight: vi.fn(),
      dir: { az: 0, el: 45 },
      onDir: vi.fn(),
      onDirReset: vi.fn(),
      seeThrough: false,
      onSeeThrough: vi.fn(),
      plate: true,
      onPlate: vi.fn(),
      orient,
    };
    return { p, orient, view: render(<StageRail {...p} />) };
  };

  it('fits the view and toggles see-through, which reports its state', async () => {
    const user = userEvent.setup();
    const { p, view } = rail();
    await user.click(screen.getByRole('button', { name: 'Fit view' }));
    expect(p.onFit).toHaveBeenCalledTimes(1);
    const see = screen.getByRole('button', { name: 'Show transparency' });
    expect(see).toHaveAttribute('aria-pressed', 'false');
    await user.click(see);
    expect(p.onSeeThrough).toHaveBeenCalledWith(true);
    view.rerender(<StageRail {...p} seeThrough />);
    expect(see).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles the build plate, which reports its state', async () => {
    const user = userEvent.setup();
    const { p, view } = rail();
    const plate = screen.getByRole('button', { name: 'Build plate' });
    expect(plate).toHaveAttribute('aria-pressed', 'true');
    await user.click(plate);
    expect(p.onPlate).toHaveBeenCalledWith(false);
    view.rerender(<StageRail {...p} plate={false} />);
    expect(plate).toHaveAttribute('aria-pressed', 'false');
  });

  it('the light panel lists all five, reports the chosen one and closes on Escape', async () => {
    const user = userEvent.setup();
    const { p } = rail();
    await user.click(
      screen.getByRole('button', { name: 'Lighting: Colour-true' }),
    );
    const panel = screen.getByRole('group', { name: 'Lighting' });
    expect(
      within(panel)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual(['Colour-true', 'Studio', 'Window', 'Overhead', 'Backlit']);
    expect(
      within(panel).getByRole('radio', { name: 'Colour-true' }),
    ).toBeChecked();
    await user.click(within(panel).getByRole('radio', { name: 'Overhead' }));
    expect(p.onLight).toHaveBeenCalledWith('overhead');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Lighting' })).toBeNull();
  });

  it('the rotate tool switches on and stays on a click outside; Escape leaves it', async () => {
    const user = userEvent.setup();
    const { p, orient, view } = rail();
    const button = screen.getByRole('button', { name: 'Rotate' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(orient.onToggle).toHaveBeenLastCalledWith(true);
    view.rerender(<StageRail {...p} orient={{ ...orient, on: true }} />);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    orient.onToggle.mockClear();
    await user.click(document.body);
    expect(orient.onToggle).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(orient.onToggle).toHaveBeenLastCalledWith(false);
  });

  it('the arrow keys turn about the named axis; Reset is there only for a turned model', async () => {
    const user = userEvent.setup();
    const { p, orient, view } = rail();
    const on = { ...orient, on: true };
    view.rerender(<StageRail {...p} orient={on} />);
    expect(
      screen.queryByRole('button', { name: 'Reset orientation' }),
    ).toBeNull();
    screen.getByRole('button', { name: 'X axis' }).focus();
    await user.keyboard('{ArrowUp}{ArrowDown}');
    screen.getByRole('button', { name: 'Z axis' }).focus();
    await user.keyboard('{ArrowLeft}{ArrowRight}{Enter}');
    expect(orient.onTurn.mock.calls).toEqual([
      ['x', 15],
      ['x', -15],
      ['z', -15],
      ['z', 15],
      ['z', 15],
    ]);
    view.rerender(<StageRail {...p} orient={{ ...on, rotated: true }} />);
    await user.click(screen.getByRole('button', { name: 'Reset orientation' }));
    expect(orient.onReset).toHaveBeenCalled();
  });
});

describe('ViewSwitch', () => {
  it('marks the current view and switches it', async () => {
    const user = userEvent.setup();
    const onMode = vi.fn();
    const { rerender } = render(
      <ViewSwitch mode="predicted" onMode={onMode} />,
    );
    const model = screen.getByRole('button', { name: 'Model' });
    const print = screen.getByRole('button', { name: 'Print' });
    expect(print).toHaveAttribute('aria-pressed', 'true');
    expect(model).toHaveAttribute('aria-pressed', 'false');
    await user.click(model);
    expect(onMode).toHaveBeenCalledWith('painted');
    rerender(<ViewSwitch mode="painted" onMode={onMode} />);
    expect(model).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('EmptyState', () => {
  it('offers open and the example, and shows what is loaded below the drop zone', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onExample = vi.fn();
    render(
      <EmptyState
        status={null}
        setup={<div data-testid="setup">setup</div>}
        onOpen={onOpen}
        onGuide={vi.fn()}
        onExample={onExample}
        onFiles={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Open model…' }));
    await user.click(screen.getByRole('button', { name: 'Lighthouse' }));
    expect(onOpen).toHaveBeenCalled();
    expect(onExample).toHaveBeenCalled();
    expect(screen.getByTestId('setup')).toBeInTheDocument();
  });
});
