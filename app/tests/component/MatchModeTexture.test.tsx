// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import './setup';
import { installFakeIdb, removeFakeIdb } from '../helpers/fakeIdb';
import { TEXTURED_FILES } from './helpers';

vi.mock('../../src/components/Viewer', () => ({
  Viewer: () => <div data-testid="viewer" />,
}));

const converted = vi.hoisted(() => ({ modes: [] as (string | undefined)[] }));
vi.mock('../../src/lib/textured', async (orig) => {
  const m = await orig<typeof import('../../src/lib/textured')>();
  return {
    ...m,
    convertSource: (...a: Parameters<typeof m.convertSource>) => {
      converted.modes.push(a[2]?.mappingMode);
      return m.convertSource(...a);
    },
  };
});

import App from '../../src/App';
import { WORK_TEST_TIMEOUT, modelShown } from '../helpers/awaitWork';

vi.setConfig({ testTimeout: WORK_TEST_TIMEOUT });

beforeAll(() => installNodeImageDecoder());
beforeEach(() => {
  window.history.pushState({}, '', '/');
  converted.modes = [];
});

const NOTE = 'Colour edits kept; texture colours not redone.';

/** A model whose colours the printer cannot all reach, so each Match colours mode converts it differently. */
async function openPly() {
  const user = userEvent.setup();
  const r = render(<App />);
  await user.upload(
    r.container.querySelector(
      'input[type="file"]:not([accept*="json"])',
    ) as HTMLInputElement,
    TEXTURED_FILES.ply(),
  );
  await screen.findByRole('heading', { name: 'Textured model' });
  await waitFor(() =>
    expect(
      r.container.querySelectorAll('.palette .row').length,
    ).toBeGreaterThan(1),
  );
  await waitFor(() => expect(converted.modes).toHaveLength(1));
  return { user, ...r };
}
/** What each row shows: the colour to match, the print colour, the mix and the match level. */
const targets = (c: HTMLElement) =>
  [...c.querySelectorAll('.palette .row')].map((r) =>
    [...r.querySelectorAll('[role="img"]')]
      .map((e) => e.getAttribute('aria-label'))
      .join(' / '),
  );
const undoTip = () =>
  screen.getByRole('button', { name: 'Undo' }).getAttribute('data-step');

describe('Match colours on a textured model', () => {
  it('without palette edits the texture is converted again under the new mode, in one undo step with the recipes', async () => {
    const { user, container } = await openPly();
    const before = targets(container);
    const stepBefore = undoTip();
    await user.click(screen.getByRole('radio', { name: 'Closest colour' }));
    await waitFor(() => expect(converted.modes).toEqual(['baseline', 'none']));
    await waitFor(() =>
      expect(undoTip()).toBe('Match colours: Closest colour'),
    );
    expect(screen.queryByText(NOTE)).toBeNull();
    const after = targets(container);
    expect(after).not.toEqual(before);
    // one step: the model, the palette and the recipes come back together
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('radio', { name: 'Keep hue' })).toBeChecked();
    expect(targets(container)).toEqual(before);
    expect(undoTip()).toBe(stepBefore);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(targets(container)).toEqual(after);
    expect(converted.modes).toEqual(['baseline', 'none']);
  });

  it('with a locked colour only the recipes are solved again, and one line says so', async () => {
    const { user, container } = await openPly();
    const before = targets(container).map((t) => t);
    await user.click(
      container.querySelector('.palette .row .lockbtn') as HTMLElement,
    );
    expect(screen.queryByText(NOTE)).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Closest colour' }));
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    expect(converted.modes).toEqual(['baseline']);
    expect(undoTip()).toBe('Match colours: Closest colour');
    expect(container.querySelectorAll('.palette .row')).toHaveLength(
      before.length,
    );
    // undo takes the mode back and the line goes with it
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('a model opened after Closest colour is converted and solved with Keep hue, so the switch still changes it', async () => {
    const { user, container } = await openPly();
    const keepHue = targets(container);
    await user.click(screen.getByRole('radio', { name: 'Closest colour' }));
    await waitFor(() => expect(targets(container)).not.toEqual(keepHue));
    const closest = targets(container);
    await waitFor(() => expect(converted.modes).toEqual(['baseline', 'none']));
    await user.upload(
      container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      TEXTURED_FILES.ply(),
    );
    await waitFor(() => expect(converted.modes).toHaveLength(3));
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Keep hue' })).toBeChecked(),
    );
    await waitFor(() => expect(targets(container)).toEqual(keepHue));
    expect(converted.modes[2]).toBe('baseline');
    await user.click(screen.getByRole('radio', { name: 'Closest colour' }));
    await waitFor(() => expect(targets(container)).toEqual(closest));
  });

  it('several models opened over a Closest colour project are converted with Keep hue, which the control shows', async () => {
    const { user, container } = await openPly();
    await user.click(screen.getByRole('radio', { name: 'Closest colour' }));
    await waitFor(() => expect(converted.modes).toEqual(['baseline', 'none']));
    const ply = [TEXTURED_FILES.ply()].flat()[0];
    await user.upload(
      container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      [new File([ply], 'a.ply'), new File([ply], 'b.ply')],
    );
    await waitFor(() => expect(converted.modes).toHaveLength(4));
    expect(converted.modes.slice(2)).toEqual(['baseline', 'baseline']);
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Keep hue' })).toBeChecked(),
    );
  });

  it('a reload converts the texture with the saved mode, so the colours can still be redone', async () => {
    installFakeIdb();
    try {
      const first = await openPly();
      const keepHue = targets(first.container);
      await first.user.click(
        screen.getByRole('radio', { name: 'Closest colour' }),
      );
      await waitFor(() =>
        expect(targets(first.container)).not.toEqual(keepHue),
      );
      const closest = targets(first.container);
      await waitFor(
        () =>
          expect(localStorage.getItem('p3c-recolor.session')).toContain(
            '"none"',
          ),
        { timeout: 5000 },
      );
      first.unmount();
      converted.modes = [];
      const { container } = render(<App />);
      await waitFor(() => expect(targets(container)).toEqual(closest), {
        timeout: 20_000,
      });
      expect(converted.modes).toEqual(['none']);
      await first.user.click(screen.getByRole('radio', { name: 'Keep hue' }));
      expect(screen.queryByText(NOTE)).toBeNull();
      await waitFor(() => expect(targets(container)).toEqual(keepHue));
    } finally {
      removeFakeIdb();
    }
  });

  it('a switch that leaves every mix as it was says so', async () => {
    const { user, container } = await openPly();
    for (const b of container.querySelectorAll('.palette .row .lockbtn'))
      await user.click(b as HTMLElement);
    expect(screen.queryByText('No mix changed.')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Closest colour' }));
    expect(await screen.findByText('No mix changed.')).toBeInTheDocument();
  });

  it('a model that is not a texture has no line and no conversion', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    const { fixtureFile } = await import('./helpers');
    await user.upload(
      container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      fixtureFile('painted_cube.3mf'),
    );
    await modelShown();
    await user.click(screen.getByRole('radio', { name: 'Closest colour' }));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(converted.modes).toEqual([]);
  });
});
