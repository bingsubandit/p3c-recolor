// Presentational pieces of the calibration dialog: the photo tips' text, the agreement bar and the check rows.
// No state; the dialog (CalibrationDialog.tsx) owns the flow.
import { DIFFERENT_DE, matchLevel } from '../lib/matchLevel';
import { ScaleBar } from '../ui';
import { Icon, type IconName } from './Icon';

export const CAL_STEPS = ['Print', 'Photo', 'Result'] as const;

/** The words under the pictures of how to take the photo (lib/calibration/photoText.ts has the full protocol). */
export const PHOTO_LABELS = {
  front: 'The side with the small tab is the front',
  dark: 'Dark cloth behind',
  light: 'Light in front, soft, no reflections',
  glare: 'Hold on white, then darken until no glare',
  paper: 'White paper beside',
  filters: 'Live Photo, HDR, filters off',
} as const;

/** The line of the drop area: what no picture shows. */
export const PHOTO_HINT =
  'Straight on, card fills the frame. 2+ photos, RAW if you can.';

/**
 * The error on the card's patches before and after the fit, to scale (median dE00, shorter is closer), with the level
 * word of lib/matchLevel.ts and a mark where a colour starts to count as different.
 */
export function FitChange({
  before,
  after,
}: {
  before: number;
  after: number;
}) {
  const max = Math.max(before, after, DIFFERENT_DE);
  const rows = [
    ['Before', before],
    ['Now', after],
  ] as const;
  return (
    <div className="ca-change" data-testid="fit-change">
      {rows.map(([label, de]) => {
        const m = matchLevel(de);
        return (
          <ScaleBar
            key={label}
            label={label}
            value={de}
            max={max}
            mark={DIFFERENT_DE}
            tone={m.bars >= 3 ? 'good' : m.bars === 2 ? 'mid' : 'bad'}
            text={`ΔE00 ${de.toFixed(1)}, ${m.label.toLowerCase()}`}
          />
        );
      })}
      <p>Colour error on the card: past the line looks different.</p>
    </div>
  );
}

/**
 * How well predicted colours agree with the print: the median dE00 shown as a horizontal bar filled by its match
 * level (lib/matchLevel.ts, the same levels as the meters of the palette), with its word.
 */
export function AgreementBar({
  label,
  de,
}: {
  label: string;
  de: number;
}) {
  const m = matchLevel(de);
  const tone = m.bars >= 3 ? 'good' : m.bars === 2 ? 'mid' : 'bad';
  return (
    <div className="cal-agree" data-testid="agreement" data-bars={m.bars}>
      <div className="head">
        <span>{label}</span>
        <b>
          {m.label} <small>(median ΔE00 {de.toFixed(1)})</small>
        </b>
      </div>
      <div
        className={`track ${tone}`}
        role="img"
        aria-label={`${label}: ${m.label}, level ${m.bars} of 5`}
      >
        <i style={{ width: `${(m.bars / 5) * 100}%` }} />
      </div>
    </div>
  );
}

export type CheckState = 'ok' | 'warn' | 'bad';

const CHECK_ICON: Record<CheckState, IconName> = {
  ok: 'circle-check',
  warn: 'triangle-alert',
  bad: 'circle-alert',
};

/** One check as an icon row: the state is the icon and the word, never the colour alone. */
export function CheckRow({
  state,
  children,
  detail,
}: {
  state: CheckState;
  children: React.ReactNode;
  detail?: string;
}) {
  return (
    <li className={`cal-check ${state}`} data-state={state}>
      <span className="ic">
        <Icon name={CHECK_ICON[state]} />
      </span>
      <span>
        <span className="sr-only">
          {state === 'ok'
            ? 'Passed: '
            : state === 'warn'
              ? 'Warning: '
              : 'Problem: '}
        </span>
        {children}
        {detail && <small>{detail}</small>}
      </span>
    </li>
  );
}
