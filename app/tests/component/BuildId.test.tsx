// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusBar } from '../../src/components/StatusBar';
import { formatBuildId } from '../../src/lib/buildId';
import './setup';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('build id', () => {
  it('formats the short sha and the date', () => {
    expect(formatBuildId('abc1234', '2026-12-15')).toBe('abc1234 · 2026-12-15');
  });

  it('takes the injected sha and date', async () => {
    vi.stubGlobal('__BUILD_SHA__', 'abc1234');
    vi.stubGlobal('__BUILD_DATE__', '2026-12-15');
    vi.resetModules();
    const m = await import('../../src/lib/buildId');
    expect(m.BUILD_ID).toBe('abc1234 · 2026-12-15');
  });

  it('says unknown when nothing was injected', async () => {
    vi.resetModules();
    const m = await import('../../src/lib/buildId');
    expect(m.BUILD_ID).toBe('unknown · unknown');
  });

  it('is shown in the status bar footer', () => {
    render(<StatusBar trust={null} note="n" noteTip="tip" credits={null} />);
    expect(screen.getByTestId('build-id')).toHaveTextContent(
      /^Build \S+ · \S+$/,
    );
  });
});
