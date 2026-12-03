import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { clearAll } from '../../src/lib/corrections';

afterEach(() => {
  cleanup();
  clearAll();
  localStorage.clear();
  vi.restoreAllMocks();
});
