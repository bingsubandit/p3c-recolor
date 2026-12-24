// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Credits } from '../../src/components/Credits';
import './setup';

describe('Credits', () => {
  it('shows the OpenPrintTag line and the full licence texts, and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Credits onClose={onClose} />);
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      'Credits and version',
    );
    expect(screen.getByTestId('credits-font-line')).toHaveTextContent(
      'Figtree',
    );
    expect(screen.getByTestId('credits-font-licence')).toHaveTextContent(
      'SIL Open Font License',
    );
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
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('credits filamentcolors.xyz with author, licence link and what was changed', async () => {
    render(<Credits onClose={() => undefined} />);
    const p = screen.getByTestId('credits-filamentcolors');
    expect(p).toHaveTextContent('filamentcolors.xyz (Joe Kaufeld)');
    expect(p).toHaveTextContent('Creative Commons Attribution 4.0');
    expect(p).toHaveTextContent(
      'Changed: matched to our filament list and reduced to name, colour and TD.',
    );
    expect(
      within(p).getByRole('link', { name: 'filamentcolors.xyz' }),
    ).toHaveAttribute('href', 'https://filamentcolors.xyz/');
    expect(within(p).getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/4.0/',
    );
  });
});
