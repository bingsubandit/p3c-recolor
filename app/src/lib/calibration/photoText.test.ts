import { describe, expect, it } from 'vitest';
import { PHOTO_PROTOCOL } from './photoText';

describe('photo protocol text', () => {
  it('requires paper, also overhead, and filters off; RAW is only announced', () => {
    expect(PHOTO_PROTOCOL).toMatch(/white paper must be in the frame/);
    expect(PHOTO_PROTOCOL).toMatch(/overhead/);
    expect(PHOTO_PROTOCOL).toMatch(/Live Photo/);
    expect(PHOTO_PROTOCOL).toMatch(/RAW \(ProRAW or DNG\) is preferred/);
    expect(PHOTO_PROTOCOL).not.toMatch(/optional/i);
  });
});
