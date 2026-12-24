import { describe, expect, it } from 'vitest';
import { P3C_PROFILE } from '../printers';
import { findPrinterModel, listPrinterModels } from './catalogue';
import {
  MAX_PHYSICAL_FILAMENTS,
  aboveShippedNote,
  maxFilaments,
  physicalSlotsFor,
  profileForModel,
  shippedFilaments,
  switchNote,
} from './slots';

const m = (id: string) => findPrinterModel(id)!;

describe('filament slots of a catalogue model', () => {
  it('the P3C ships 5 heads and takes up to 7', () => {
    expect(shippedFilaments(m('bambu-p3c'))).toBe(5);
    expect(maxFilaments(m('bambu-p3c'))).toBe(7);
  });
  it("printers fed by AMS units use the unit capacity; without data only Studio's limit of 32 applies", () => {
    expect(maxFilaments(m('bambu-x1-carbon'))).toBe(16);
    expect(maxFilaments(m('bambu-a1'))).toBe(MAX_PHYSICAL_FILAMENTS);
    expect(shippedFilaments(m('bambu-x1-carbon'))).toBeNull();
  });
  it('every model gives a plain-language note and a positive bound', () => {
    for (const x of listPrinterModels()) {
      expect(maxFilaments(x)).toBeGreaterThan(0);
      expect(switchNote(x)).toMatch(/\.$/);
      expect(switchNote(x)).not.toMatch(/verified|tested|role/i);
    }
  });
  it('physical slots are the shipped count or the filament count, whichever is more', () => {
    expect(physicalSlotsFor(m('bambu-p3c'), 3)).toBe(5);
    expect(physicalSlotsFor(m('bambu-p3c'), 7)).toBe(7);
    expect(physicalSlotsFor(m('bambu-x1-carbon'), 3)).toBe(3);
  });
  it('notes a count above the shipped heads, and above one AMS', () => {
    expect(aboveShippedNote(m('bambu-p3c'), 5)).toBeNull();
    expect(aboveShippedNote(m('bambu-p3c'), 6)).toMatch(
      /comes with 5 print heads/,
    );
    expect(aboveShippedNote(m('bambu-x1-carbon'), 4)).toBeNull();
    expect(aboveShippedNote(m('bambu-x1-carbon'), 5)).toMatch(/more than one/);
    expect(aboveShippedNote(m('bambu-h2c'), 7)).toBeNull();
    // no swap data for the A1: no assumption, so no note
    expect(aboveShippedNote(m('bambu-a1'), 20)).toBeNull();
  });
  it('the P3C with up to 5 filaments is the unchanged built-in profile', () => {
    expect(profileForModel(m('bambu-p3c'), 5, P3C_PROFILE)).toBe(P3C_PROFILE);
    expect(profileForModel(m('bambu-p3c'), 2, P3C_PROFILE)).toBe(P3C_PROFILE);
    expect(profileForModel(m('bambu-p3c'), 6, P3C_PROFILE)).toMatchObject({
      modelId: 'bambu-p3c',
      physicalSlots: 6,
    });
    expect(profileForModel(m('bambu-a1'), 3, P3C_PROFILE)).toMatchObject({
      modelId: 'bambu-a1',
      physicalSlots: 3,
    });
  });
  it('no printer data carries a verified flag', () => {
    expect(JSON.stringify(listPrinterModels())).not.toMatch(/verified/i);
  });
});
