// The photo quality issues of one calibration photo: what is wrong, which nubs, and how to retake.
import {
  hasBlocking,
  type QualityIssue,
} from '../lib/calibration/photoQuality';
import { Disclosure, Tile } from '../ui';
import { NoGlare } from './PhotoPictures';

export function PhotoIssues({
  issues,
  labelOffset = 0,
  noun = 'nub',
  short = false,
}: {
  issues: QualityIssue[];
  /** added to the nub numbers shown (a piece of a larger plan) */
  labelOffset?: number;
  /** what a number names: a patch of a card, a nub of the old plate */
  noun?: 'nub' | 'patch';
  /** one sentence with what to do per issue; what is wrong opens below it */
  short?: boolean;
}) {
  if (!issues.length) return null;
  const affected = (i: QualityIssue) =>
    i.nubs.length
      ? `Affected: ${noun}${i.nubs.length > 1 ? (noun === 'patch' ? 'es' : 's') : ''} ${i.nubs.map((n) => n + 1 + labelOffset).join(', ')}.`
      : '';
  // one short sentence; for the back of the card and a cut-off card the message already is one
  const what = (i: QualityIssue) =>
    i.code === 'back-of-card' || i.code === 'outline-off'
      ? i.message
      : i.code === 'clipped-highlights' && i.message !== i.retake
        ? 'White too bright: retake darker.'
        : i.retake;
  if (short)
    return (
      <div className="quality" role="group" aria-label="Photo quality">
        <ul>
          {issues.map((i, k) => (
            <li key={k} data-severity={i.severity} data-code={i.code}>
              <Disclosure
                tone={i.severity === 'block' ? 'bad' : 'warn'}
                title={what(i)}
              >
                <p>
                  {what(i) !== i.message && i.message}{' '}
                  {what(i) !== i.retake && i.retake} {affected(i)}
                </p>
              </Disclosure>
              {i.code === 'clipped-highlights' && i.severity === 'block' && (
                <Tile picture={<NoGlare />}>
                  Hold on white, then darken until no glare
                </Tile>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <div className="quality" role="group" aria-label="Photo quality">
      <p className={hasBlocking(issues) ? 'note bad' : 'note'}>
        <b>
          {hasBlocking(issues)
            ? 'Retake this photo:'
            : 'Usable, but could be better:'}
        </b>
      </p>
      <ul>
        {issues.map((i, k) => (
          <li
            key={k}
            className={i.severity === 'block' ? 'bad' : undefined}
            data-severity={i.severity}
            data-code={i.code}
          >
            <b>{i.severity === 'block' ? 'Problem' : 'Warning'}:</b> {i.message}{' '}
            <i>To fix: {i.retake}</i>
            {i.nubs.length > 0 && (
              <>
                {' '}
                <span className="affected">
                  Affected: {noun}
                  {i.nubs.length > 1
                    ? noun === 'patch'
                      ? 'es'
                      : 's'
                    : ''}{' '}
                  {i.nubs.map((n) => n + 1 + labelOffset).join(', ')}.
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
