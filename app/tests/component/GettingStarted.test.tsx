// @vitest-environment jsdom
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import './setup';
import { GettingStarted } from '../../src/components/GettingStarted';

afterEach(cleanup);

const open = (hasModel: boolean) => {
  const actions = {
    onClose: vi.fn(),
    onOpen: vi.fn(),
    onExamples: vi.fn(),
    onSetup: vi.fn(),
    onColours: vi.fn(),
    onCalibrate: vi.fn(),
    onExport: vi.fn(),
  };
  render(
    <GettingStarted hasModel={hasModel} canExport={hasModel} {...actions} />,
  );
  return actions;
};
const button = (name: string) => screen.getByRole('button', { name });

describe('Getting started', () => {
  it('has five numbered steps, each with a heading and a described picture that exists', () => {
    open(false);
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual([
      '1. Open a model',
      '2. Choose your filaments',
      '3. Check the colours',
      '4. Calibrate for better colours (optional)',
      '5. Export and print',
    ]);
    const pictures = screen.getAllByRole('img');
    expect(pictures).toHaveLength(5);
    for (const img of pictures) {
      expect(img.getAttribute('alt')!.length).toBeGreaterThan(20);
      const file = img.getAttribute('src')!.replace(/^.*?guide\//, '');
      expect(existsSync(join('public', 'guide', file)), file).toBe(true);
    }
  });

  it('closes and goes to the place a button names', async () => {
    const user = userEvent.setup();
    const actions = open(true);
    for (const [name, run] of [
      ['Open model…', actions.onOpen],
      ['Examples…', actions.onExamples],
      ['Open Setup', actions.onSetup],
      ['Back to my model', actions.onColours],
      ['Calibrate…', actions.onCalibrate],
      ['Export 3MF…', actions.onExport],
    ] as const) {
      await user.click(button(name));
      expect(run).toHaveBeenCalledOnce();
    }
    expect(actions.onClose).toHaveBeenCalledTimes(6);
  });

  it('without a model offers the example, and no export yet', () => {
    open(false);
    expect(button('Try the lighthouse')).toBeEnabled();
    expect(button('Export 3MF…')).toBeDisabled();
    expect(screen.getByText('Open a model first.')).toBeInTheDocument();
  });
});
