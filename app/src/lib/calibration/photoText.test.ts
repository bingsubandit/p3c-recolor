import { describe, expect, it } from 'vitest';
import { BUILTIN_SET, type FilamentSet } from '../filaments';
import { PHOTO_PROTOCOL, blackSlotReminder } from './photoText';

const set = (black: { td?: number; hex?: string }): FilamentSet => ({
  id: 't',
  name: 'T',
  filaments: [
    { slot: 1, name: 'Red', hex: '#cc2222' },
    { slot: 2, name: 'White', hex: '#f0f0f0' },
    { slot: 3, name: 'Mist Black', hex: black.hex ?? '#141414', td: black.td },
  ],
});

describe('photo protocol text', () => {
  it('requires paper, also overhead, and filters off; RAW is only announced', () => {
    expect(PHOTO_PROTOCOL).toMatch(/white paper must be in the frame/);
    expect(PHOTO_PROTOCOL).toMatch(/overhead/);
    expect(PHOTO_PROTOCOL).toMatch(/Live Photo/);
    expect(PHOTO_PROTOCOL).toMatch(/RAW support in the app is coming/);
    expect(PHOTO_PROTOCOL).not.toMatch(/optional/i);
  });
});

describe('black slot reminder', () => {
  it('uses the own slot numbering of the standard CMYKW set', () => {
    const r = blackSlotReminder(BUILTIN_SET);
    expect(r.slot).toBe(4);
    expect(r.translucent).toBe(false);
    expect(r.text).toContain('1 Cyan');
    expect(r.text).toContain('Put an opaque black in slot 4');
  });
  it('asks for an opaque black in the slot of a translucent black', () => {
    const r = blackSlotReminder(set({ td: 12 }));
    expect(r.slot).toBe(3);
    expect(r.translucent).toBe(true);
    expect(r.text).toContain('Put an opaque black in slot 3');
    expect(r.text).toContain('translucent');
  });
  it('says nothing for a set without a black', () => {
    const r = blackSlotReminder({
      ...set({}),
      filaments: [
        { slot: 1, name: 'Red', hex: '#cc2222' },
        { slot: 2, name: 'White', hex: '#f0f0f0' },
      ],
    });
    expect(r.text).toBe('');
  });
});
