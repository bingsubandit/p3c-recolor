import { describe, expect, it } from 'vitest';
import { expectedModel, waitOver } from './opening';
import { emptySession, parseSession, SESSION_VERSION } from './session';

const stored = (objects: number, active: number | null) =>
  parseSession({
    v: SESSION_VERSION,
    prefs: {},
    project: {
      objects: Array.from({ length: objects }, (_, i) => ({
        id: i + 1,
        name: `m${i + 1}`,
        colours: { 1: 1 },
      })),
      palette: { targets: { 1: '#ff0000' } },
      active,
    },
  });

describe('expectedModel', () => {
  it('is nothing without a stored model, or with one that cannot be read', () => {
    expect(expectedModel(emptySession())).toBeNull();
    expect(expectedModel(parseSession('nonsense'))).toBeNull();
    expect(
      expectedModel(parseSession({ v: SESSION_VERSION, project: {} })),
    ).toBeNull();
  });

  it('takes the name, the further objects and the open inspector', () => {
    expect(expectedModel(stored(1, null))).toEqual({
      name: 'm1',
      more: 0,
      inspector: false,
    });
    expect(expectedModel(stored(3, 1))).toEqual({
      name: 'm1',
      more: 2,
      inspector: true,
    });
  });

  it('names objects split from one file after it, without a count', () => {
    const split = (file: string[]) =>
      parseSession({
        v: SESSION_VERSION,
        prefs: {},
        project: {
          objects: file.map((f, i) => ({
            id: i + 1,
            name: `m${i + 1}`,
            colours: { 1: 1 },
            items: [i],
            file: f,
            record: `project-files-${f}`,
          })),
          palette: { targets: { 1: '#ff0000' } },
        },
      });
    expect(expectedModel(split(['vase', 'vase']))).toMatchObject({
      name: 'vase',
      more: 0,
    });
    expect(expectedModel(split(['vase', 'lamp']))).toMatchObject({
      name: 'm1',
      more: 1,
    });
  });
});

describe('waitOver', () => {
  const base = { drawn: false, started: false, reading: false, objects: 0 };

  it('waits while the start runs, a file is read or objects are not drawn yet', () => {
    expect(waitOver(base)).toBe(false);
    expect(waitOver({ ...base, started: true, reading: true })).toBe(false);
    expect(waitOver({ ...base, started: true, objects: 1 })).toBe(false);
  });

  it('ends with the model drawn, or with nothing left to come', () => {
    expect(waitOver({ ...base, drawn: true })).toBe(true);
    expect(waitOver({ ...base, started: true })).toBe(true);
  });
});
