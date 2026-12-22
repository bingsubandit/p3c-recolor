// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { EmptyState } from '../../src/components/EmptyState';
import { StatusBar } from '../../src/components/StatusBar';
import type { LandingStatus } from '../../src/lib/landingStatus';
import { Toolbar } from '../../src/components/Toolbar';
import { ViewToggle } from '../../src/components/ViewToggle';
import './setup';

describe('Toolbar', () => {
  const props = () => ({
    hasModel: true,
    seeThrough: false,
    onSeeThrough: vi.fn(),
    printerLabel: 'P3C · 5 heads',
    onOpen: vi.fn(),
    onPrinter: vi.fn(),
    onCalibrate: vi.fn(),
    onExport: vi.fn(),
    exportDisabled: false,
    exportTip: 'Save it',
  });

  it('every control fires its action; the see-through button reports its state', async () => {
    const user = userEvent.setup();
    const p = props();
    const { rerender } = render(<Toolbar {...p} />);
    await user.click(screen.getByRole('button', { name: 'Open model' }));
    await user.click(screen.getByRole('button', { name: /^Printer: P3C/ }));
    await user.click(screen.getByRole('button', { name: 'Calibrate' }));
    await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
    const see = screen.getByRole('button', { name: 'Show transparency' });
    expect(see).toHaveAttribute('aria-pressed', 'false');
    await user.click(see);
    expect(p.onOpen).toHaveBeenCalled();
    expect(p.onPrinter).toHaveBeenCalled();
    expect(p.onCalibrate).toHaveBeenCalled();
    expect(p.onExport).toHaveBeenCalled();
    expect(p.onSeeThrough).toHaveBeenCalledWith(true);
    rerender(<Toolbar {...p} seeThrough />);
    expect(see).toHaveAttribute('aria-pressed', 'true');
  });

  it('without a model Export and see-through are disabled and do nothing', async () => {
    const user = userEvent.setup();
    const p = { ...props(), hasModel: false, exportDisabled: true };
    render(<Toolbar {...p} />);
    expect(screen.getByRole('button', { name: 'Export 3MF' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Show transparency' }),
    ).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
    expect(p.onExport).not.toHaveBeenCalled();
    // opening a model stays possible
    await user.click(screen.getByRole('button', { name: 'Open model' }));
    expect(p.onOpen).toHaveBeenCalled();
  });

  it('shows the tooltip text for icon buttons as data-tip (the CSS shows it after 400 ms)', () => {
    render(<Toolbar {...props()} />);
    expect(screen.getByRole('button', { name: 'Open model' })).toHaveAttribute(
      'data-tip',
      'Open model…',
    );
  });
});

describe('ViewToggle', () => {
  it('marks the current view, switches it and resets the view', async () => {
    const user = userEvent.setup();
    const onMode = vi.fn();
    const onReset = vi.fn();
    const { rerender } = render(
      <ViewToggle mode="predicted" onMode={onMode} onResetView={onReset} />,
    );
    const painted = screen.getByRole('button', { name: 'Painted' });
    const predicted = screen.getByRole('button', { name: 'Predicted print' });
    expect(predicted).toHaveAttribute('aria-pressed', 'true');
    expect(painted).toHaveAttribute('aria-pressed', 'false');
    await user.click(painted);
    expect(onMode).toHaveBeenCalledWith('painted');
    rerender(
      <ViewToggle mode="painted" onMode={onMode} onResetView={onReset} />,
    );
    expect(painted).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Reset view' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});

describe('StatusBar', () => {
  it('shows the trust slot, the summary, layer height and walls, and credits', () => {
    render(
      <StatusBar
        trust={<span>Estimates</span>}
        note="Assumes 3+ walls"
        noteTip="Uncalibrated estimates from hex colours and TD"
        layerHeight={0.2}
        walls={3}
        credits={<button>Credits</button>}
      />,
    );
    const bar = screen.getByRole('contentinfo');
    expect(bar).toHaveTextContent('Estimates');
    // the short note is the text; the long sentence is its tooltip and accessible name
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('Assumes 3+ walls');
    expect(note).toHaveAttribute(
      'data-tip',
      'Uncalibrated estimates from hex colours and TD',
    );
    expect(note).toHaveAccessibleName(
      'Uncalibrated estimates from hex colours and TD',
    );
    expect(note).toHaveAttribute('tabindex', '0');
    expect(screen.getByTestId('print-facts')).toHaveTextContent(
      '0.20 mm · 3 walls',
    );
    expect(screen.getByRole('button', { name: 'Credits' })).toBeInTheDocument();
  });

  it('leaves out layer height and walls when the printer template has none', () => {
    render(<StatusBar trust={null} note="x" noteTip="x" credits={null} />);
    expect(screen.queryByTestId('print-facts')).toBeNull();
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
