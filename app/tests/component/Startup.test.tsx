// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import './setup';

/** What the repair of a half-done clear puts back: stored after the app's modules have read the storage. */
const STORED = JSON.stringify({
  version: 2,
  sets: { starter: { kept: { lin: [0.5, 0.5, 0.5], parts: [] } } },
});

vi.mock('../../src/lib/userState/clear', () => ({
  recover: () => {
    localStorage.setItem('p3c-recolor.corrections.v2', STORED);
    return Promise.resolve('back');
  },
}));

import { Startup } from '../../src/components/Startup';
import * as Corr from '../../src/lib/corrections';

describe('start-up', () => {
  it('reads the corrections again once a half-done change has been taken back', async () => {
    const read = vi.spyOn(Corr, 'syncFromOtherTab');
    render(<Startup>{(repaired) => <p>app {repaired}</p>}</Startup>);
    expect(await screen.findByText('app back')).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith(null);
  });
});
