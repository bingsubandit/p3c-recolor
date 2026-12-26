// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import './setup';
import { EmptyState } from '../../src/components/EmptyState';

const pointer = (coarse: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
afterEach(() => vi.unstubAllGlobals());

const heading = () => screen.getByRole('heading', { level: 2 }).textContent;
const start = () => (
  <EmptyState
    status={null}
    setup={null}
    onOpen={() => {}}
    onGuide={() => {}}
    onExample={() => {}}
    onFiles={() => {}}
  />
);

describe('the start heading', () => {
  it('speaks of dropping only where something can be dragged', () => {
    pointer(false);
    const { unmount } = render(start());
    expect(heading()).toBe('Drop a model to start');
    unmount();
    pointer(true);
    render(start());
    expect(heading()).toBe('Open a model');
  });
});
