// Presentational pieces of the calibration dialog: the photo tips' text, the agreement bar and the check rows.
// No state; the dialog (CalibrationDialog.tsx) owns the flow.
import {
  PHOTO_COUNT,
  CARD_BACKING,
  FRONT_NOTE,
} from '../lib/calibration/photoText';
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
    text: 'Live Photo, HDR and beauty modes off.',
  },
  {
    id: 'light',
    title: 'Soft, even light',
    text: 'A window or a lamp bounced off a white wall. No lamp at the mirror angle.',
  },
  {
    id: 'paper',
    title: 'White paper in the frame',
    text: 'Lay a sheet beside the card. It anchors white.',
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
    text: 'Press and hold a white strip, then slide the brightness down.',
  },
  {
    id: 'flat',
    title: 'Card upright and flat, straight on',
    text: `Front side (the word FRONT), camera level, the card filling most of the frame. ${FRONT_NOTE} ${CARD_BACKING}`,
  },
  {
    id: 'many',
    title: 'One photo or more',
    text: PHOTO_COUNT,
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
        Colour error, shorter is closer. Right of the line (
        {DIFFERENT_DE.toFixed(1)}) a colour counts as different.
      </p>
      <p>
        These are the card’s own patches, which the fit was made to match. New
        mixes can be further off.
      </p>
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
