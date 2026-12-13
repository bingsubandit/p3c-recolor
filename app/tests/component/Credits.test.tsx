// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Credits } from '../../src/components/Credits';
import './setup';

describe('Credits', () => {
  it('opens a popover with the OpenPrintTag line and the full MIT text', async () => {
    const user = userEvent.setup();
    render(<Credits />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Credits' }));
    expect(screen.getByTestId('credits-line')).toHaveTextContent(
      'Filament data from the OpenPrintTag database, Copyright 2025 PRUSA RESEARCH A.S., MIT licence',
    );
    const t = screen.getByTestId('credits-licence').textContent ?? '';
    expect(t).toContain('Copyright 2025 PRUSA RESEARCH A.S.');
    expect(t).toContain('Permission is hereby granted, free of charge');
    expect(t).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
    // icon licences: Lucide (ISC) and the Feather-derived icons (MIT)
    expect(screen.getByTestId('credits-icons-line')).toHaveTextContent(
      'Lucide',
    );
    const icons = screen.getByTestId('credits-icons-licence').textContent ?? '';
    expect(icons).toContain('ISC License');
    expect(icons).toContain('Copyright (c) 2013-present Cole Bemis');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
