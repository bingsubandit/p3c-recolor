// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { awaitWork } from '../helpers/awaitWork';
import './setup';

const find = () => document.querySelector('button');
const working = () => !!document.querySelector('.xp-wait');
const Fake = ({ busy, done }: { busy?: boolean; done?: boolean }) => (
  <div role="dialog">
    {busy && <p className="xp-wait">Finishing your colours</p>}
    {done ? <button type="button">Download</button> : 'Refused: too many'}
  </div>
);
const later = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

describe('awaitWork', () => {
  it('waits past the quiet allowance while progress shows', async () => {
    const r = render(<Fake busy />);
    const wait = awaitWork('The button', find, working, 100);
    await later(1500);
    r.rerender(<Fake done />);
    await expect(wait).resolves.toBeInTheDocument();
  });

  it('fails soon after progress ended without the button, saying what showed', async () => {
    const r = render(<Fake busy />);
    const wait = awaitWork('The button', find, working, 100).then(
      () => 'found',
      (e: Error) => e.message,
    );
    await later(200);
    const ended = Date.now();
    r.rerender(<Fake />);
    expect(await wait).toContain('Refused: too many');
    expect(Date.now() - ended).toBeLessThan(10_000);
  });
});
