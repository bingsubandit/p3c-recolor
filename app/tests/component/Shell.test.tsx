// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { EmptyState } from '../../src/components/EmptyState';
import { StageRail, ViewSwitch } from '../../src/components/StageTools';
import type { LandingStatus } from '../../src/lib/landingStatus';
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
      'data-tip',
      'Undo merge (Ctrl+Z)',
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
      laying: false,
      rotated: false,
      onLay: vi.fn(),
      onTip: vi.fn(),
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

  it('the orientation panel tips and turns by the typed angle, and stays open on a click outside', async () => {
    const user = userEvent.setup();
    const { orient } = rail();
    await user.click(screen.getByRole('button', { name: 'Orientation' }));
    await user.click(screen.getByRole('button', { name: 'Lay a face down' }));
    await user.click(screen.getByRole('button', { name: 'Tip forward' }));
    await user.click(screen.getByRole('button', { name: 'Tip left' }));
    const step = screen.getByRole('spinbutton', { name: 'Turn by degrees' });
    await user.clear(step);
    await user.type(step, '30');
    await user.click(screen.getByRole('button', { name: 'Turn left' }));
    await user.click(screen.getByRole('button', { name: 'Turn right' }));
    expect(orient.onLay).toHaveBeenCalled();
    expect(orient.onTip.mock.calls).toEqual([
      ['x', 90],
      ['y', -90],
    ]);
    expect(orient.onTurn.mock.calls).toEqual([[30], [-30]]);
    expect(
      screen.getByRole('button', { name: 'Reset orientation' }),
    ).toBeDisabled();
    await user.click(document.body);
    expect(
      screen.getByRole('group', { name: 'Print orientation' }),
    ).toBeInTheDocument();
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
  const landing = (over: Partial<LandingStatus> = {}): LandingStatus => ({
    kind: 'estimate',
    text: 'P3C · Starter set · colours are estimates, and you can print with them',
    canCalibrate: true,
    ...over,
  });
  const setup = (
    l: LandingStatus,
    guide?: ReactNode,
  ): Record<'onOpen' | 'onExample' | 'onCalibrate' | 'onChangeSet', Mock> => {
    const fns = {
      onOpen: vi.fn(),
      onExample: vi.fn(),
      onCalibrate: vi.fn(),
      onChangeSet: vi.fn(),
    };
    render(
      <EmptyState
        status={null}
        landing={l}
        guide={guide}
        {...fns}
        onFiles={vi.fn()}
      />,
    );
    return fns;
  };

  it('offers open and the example, and names the printer and filament set in one line with Calibrate and Change…', async () => {
    const user = userEvent.setup();
    const fns = setup(landing());
    await user.click(screen.getByRole('button', { name: 'Open model…' }));
    await user.click(screen.getByRole('button', { name: 'Try the example' }));
    await user.click(screen.getByRole('button', { name: 'Calibrate' }));
    expect(fns.onOpen).toHaveBeenCalled();
    expect(fns.onExample).toHaveBeenCalled();
    expect(fns.onCalibrate).toHaveBeenCalled();
    expect(screen.getByTestId('set-line')).toHaveTextContent(
      'P3C · Starter set · colours are estimates, and you can print with them Calibrate Change…',
    );
    expect(screen.queryByRole('list', { name: 'Filament set' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Change…' }));
    expect(fns.onChangeSet).toHaveBeenCalledTimes(1);
  });

  it('a calibrated setup has the line and Change… but no Calibrate', () => {
    setup(
      landing({
        kind: 'calibrated',
        text: 'P3C · Starter set · calibrated 2026-12-10',
        canCalibrate: false,
      }),
    );
    expect(screen.getByTestId('set-line')).toHaveTextContent(
      'P3C · Starter set · calibrated 2026-12-10 Change…',
    );
    expect(screen.queryByRole('button', { name: 'Calibrate' })).toBeNull();
  });

  it('a partly calibrated setup says how many and offers Calibrate', () => {
    setup(
      landing({
        kind: 'partial',
        text: 'P3C · Starter set · 4 of 5 filaments calibrated',
      }),
    );
    expect(screen.getByTestId('set-line')).toHaveTextContent(
      '4 of 5 filaments calibrated',
    );
    expect(screen.getByRole('button', { name: 'Calibrate' })).toBeVisible();
  });

  it('the guide replaces the status line, and the drop zone keeps working next to it', async () => {
    const user = userEvent.setup();
    const fns = setup(landing(), <div data-testid="guide">guide</div>);
    expect(screen.getByTestId('guide')).toBeInTheDocument();
    expect(screen.queryByTestId('set-line')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open model…' }));
    await user.click(screen.getByRole('button', { name: 'Try the example' }));
    expect(fns.onOpen).toHaveBeenCalled();
    expect(fns.onExample).toHaveBeenCalled();
  });
});
