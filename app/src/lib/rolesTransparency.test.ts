import { describe, expect, it } from 'vitest';
import {
  fallbackSlot,
  filamentRoles,
  setRoles,
  type FilamentSet,
  type SetFilament,
} from './filaments';

const mk = (name: string, hex: string, k: Partial<SetFilament> = {}) => ({
  slot: 0,
  name,
  hex,
  ...k,
});
const set = (fs: SetFilament[]): FilamentSet => ({
  id: 't',
  name: 't',
  filaments: fs.map((f, i) => ({ ...f, slot: i + 1 })),
});
const C = mk('Cyan', '#0086d6');
const M = mk('Magenta', '#ec008c');
const Y = mk('Yellow', '#f4ee2a');
const K = mk('Black', '#101010');
const W = mk('White', '#f5f5f5');
const CLEAR = { kind: 'clear' as const };

describe('roles with clear or translucent filaments', () => {
  it('CMYKW: black dark, white white', () => {
    expect(setRoles(set([C, M, Y, K, W]))).toEqual({ dark: [4], white: 5 });
  });
  it('CMYK + clear grey: the clear one is not white', () => {
    const s = set([
      C,
      M,
      Y,
      K,
      mk('Clear', '#e8e8e8', { transparency: CLEAR }),
    ]);
    expect(setRoles(s)).toEqual({ dark: [4] });
    expect(fallbackSlot(s)).toBe(1);
  });
  it('clear grey lighter than a real white does not take the white role', () => {
    const s = set([C, K, W, mk('Clear', '#fafafa', { transparency: CLEAR })]);
    expect(setRoles(s)).toEqual({ dark: [2], white: 3 });
  });
  it('CMYW + Mist: translucent black stays not dark', () => {
    const s = set([C, M, Y, mk('Mist', '#202020', { td: 6 }), W]);
    expect(setRoles(s)).toEqual({ dark: [], white: 5 });
  });
  it('no-white set', () => {
    expect(setRoles(set([C, M, Y, K]))).toEqual({ dark: [4] });
  });
  it('all-clear set: no roles, fallback slot 1', () => {
    const s = set([
      mk('A', '#eeeeee', { transparency: CLEAR }),
      mk('B', '#dddddd', { transparency: { kind: 'tinted' } }),
    ]);
    expect(setRoles(s)).toEqual({ dark: [] });
    expect(fallbackSlot(s)).toBe(1);
  });
  it('two whites: the lighter one only', () => {
    const r = filamentRoles([mk('W1', '#f0f0f0'), mk('W2', '#fafafa')]);
    expect(r.map((x) => x.white)).toEqual([false, true]);
  });
  it('one filament', () => {
    expect(setRoles(set([W]))).toEqual({ dark: [], white: 1 });
    expect(
      setRoles(set([mk('Clear', '#fafafa', { transparency: CLEAR })])),
    ).toEqual({ dark: [] });
  });
  it('tinted filament with unknown TD is translucent, never white or dark', () => {
    const t = mk('Tint', '#f0f0f0', { transparency: { kind: 'tinted' } });
    expect(setRoles(set([C, t]))).toEqual({ dark: [] });
    const dk = mk('TintK', '#101010', { transparency: { kind: 'tinted' } });
    expect(setRoles(set([W, dk]))).toEqual({ dark: [], white: 1 });
  });
  it('fallback skips a translucent first slot', () => {
    const s = set([mk('Clear', '#aaaaaa', { transparency: CLEAR }), C]);
    expect(fallbackSlot(s)).toBe(2);
  });
});
