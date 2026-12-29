// `currentMeasuredBase` is what the estimate's `measuredBase` would be, for the reading of photos in a render.
import { afterEach, describe, expect, it } from 'vitest';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { SET_3A } from '../../../tests/helpers/set3a';
import * as Sets from '../sets';
import * as Cal from './store';

const mem = installMemStorage();
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('currentMeasuredBase', () => {
  it('equals the built-in set’s estimate', async () => {
    await Sets.resetSetupForTests();
    expect(Cal.currentMeasuredBase()).toEqual(Cal.currentModel().measuredBase);
  });

  it('equals a custom set’s estimate', async () => {
    await Sets.saveSet(SET_3A);
    await Sets.selectSet(SET_3A.id);
    expect(Cal.currentMeasuredBase()).toEqual(Cal.currentModel().measuredBase);
  });
});
