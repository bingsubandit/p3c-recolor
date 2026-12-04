// The per-model templates load on demand; the P3C one is always there.
import { describe, expect, it } from 'vitest';
import {
  P3C_ID,
  P3C_TEMPLATE,
  ensureTemplate,
  getTemplateNotice,
  modelTemplate,
  templateOf,
  type PrinterProfile,
} from '../printers';
import { loadModelTemplateFile, modelTemplateFile } from './templates';

const profileOf = (modelId?: string): PrinterProfile => ({
  id: `t-${modelId}`,
  name: 'Test printer',
  physicalSlots: 5,
  maxMixComponents: 3,
  modelId,
});

describe('lazy model templates', () => {
  it('the P3C is loaded without a request, another model only after it is requested', async () => {
    expect(modelTemplateFile(P3C_ID)).toBeDefined();
    expect(modelTemplateFile('bambu-h2d')).toBeUndefined();
    expect(modelTemplate('bambu-h2d')).toBe(P3C_TEMPLATE);
    await ensureTemplate(profileOf('bambu-h2d'));
    expect(modelTemplateFile('bambu-h2d')).toBeDefined();
    expect(templateOf(profileOf('bambu-h2d'))).not.toBe(P3C_TEMPLATE);
    expect(getTemplateNotice()).toBeNull();
  });

  it('an unknown model falls back to the P3C and tells the user; the P3C does not', async () => {
    expect(await loadModelTemplateFile('bambu-nonexistent')).toBeUndefined();
    await ensureTemplate(profileOf('bambu-nonexistent'));
    expect(templateOf(profileOf('bambu-nonexistent'))).toBe(P3C_TEMPLATE);
    expect(getTemplateNotice()).toContain('Test printer');
    await ensureTemplate(profileOf(P3C_ID));
    expect(getTemplateNotice()).toBeNull();
  });
});
