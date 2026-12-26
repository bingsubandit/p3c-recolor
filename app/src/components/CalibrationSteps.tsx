// Presentational pieces of the calibration dialog: the photo tips' text, the agreement bar and the check rows.
// No state; the dialog (CalibrationDialog.tsx) owns the flow.
import { CARD_BACKING, FRONT_NOTE } from '../lib/calibration/photoText';
import { DIFFERENT_DE, matchLevel } from '../lib/matchLevel';
import { ScaleBar } from '../ui';
import { Icon, type IconName } from './Icon';

export const CAL_STEPS = ['Print', 'Photo', 'Result'] as const;

interface Tip {
  id: string;
  title: string;
  text: string;
}

/** The tips of the photo protocol (lib/calibration/photoText.ts has the full text). */
export const PHOTO_TIPS: readonly Tip[] = [
  {
    id: 'filters',
    title: 'Filters off',
    text: 'Live Photo, HDR, beauty off.',
  },
  {
    id: 'light',
    title: 'Soft, even light',
    text: 'Window or bounced lamp. No lamp reflection.',
  },
  {
    id: 'paper',
    title: 'White paper in the frame',
    text: 'A sheet beside the card.',
  },
  {
    id: 'raw',
    title: 'RAW if available',
    text: 'ProRAW or DNG keeps dark colours true.',
  },
];

/** How the card is held, and how many photos. */
export const PHOTO_WIDE: readonly Tip[] = [
  {
    id: 'exposure',
    title: 'White not glaring',
    text: 'Hold on a white strip, slide brightness down.',
  },
  {
    id: 'flat',
    title: 'Card upright and flat, straight on',
    text: `Camera level, card filling the frame. ${FRONT_NOTE} ${CARD_BACKING}`,
  },
  {
    id: 'many',
    title: 'One photo or more',
    text: 'One per card; more are better.',
  },
];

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
      <p>
        Shorter is closer. Past the line ({DIFFERENT_DE.toFixed(1)}): visibly
        different.
      </p>
      <p>Measured on card patches; new mixes may be further off.</p>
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
