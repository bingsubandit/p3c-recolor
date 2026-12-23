// The photo quality issues of one calibration photo: what is wrong, which nubs, and how to retake.
import {
  hasBlocking,
  type QualityIssue,
} from '../lib/calibration/photoQuality';

export function PhotoIssues({
  issues,
  labelOffset = 0,
  noun = 'nub',
}: {
  issues: QualityIssue[];
  /** added to the nub numbers shown (a piece of a larger plan) */
  labelOffset?: number;
  /** what a number names: a patch of a card, a nub of the old plate */
  noun?: 'nub' | 'patch';
}) {
  if (!issues.length) return null;
  return (
    <div className="quality" role="group" aria-label="Photo quality">
      <p className={hasBlocking(issues) ? 'note bad' : 'note'}>
        <b>
          {hasBlocking(issues)
            ? 'Retake this photo before fitting:'
            : 'This photo can be used, but could be better:'}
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
