// Presentational pieces of the calibration dialog steps: the photo tips, the camera positions, the agreement bar
// and the check rows. No state; the dialog (CalibrationDialog.tsx) owns the flow.
import {
  PHOTO_COUNT,
  CARD_BACKING,
  EXPOSURE_NOTE,
  FRONT_NOTE,
} from '../lib/calibration/photoText';
import { matchLevel } from '../lib/matchLevel';
import { Icon, type IconName } from './Icon';

export const CAL_STEPS = [
  'Print the card',
  'Take photos',
  'Upload and confirm',
  'Results',
] as const;

interface Tip {
  id: string;
  icon: IconName;
  title: string;
  text: string;
  /** the detail, shown as a tooltip */
  tip: string;
}

/** The tips of the photo protocol (lib/calibration/photoText.ts has the full text). */
export const PHOTO_TIPS: readonly Tip[] = [
  {
    id: 'filters',
    icon: 'smartphone',
    title: 'Filters off',
    text: 'Live Photo, HDR and beauty modes off.',
    tip: 'Turn Live Photo and every phone filter, HDR or beauty mode off. Phone processing crushes shadows and makes the dark patches read too light.',
  },
  {
    id: 'light',
    icon: 'sun',
    title: 'Soft, even light',
    text: 'A window or a lamp bounced off a white wall. No lamp at the mirror angle.',
    tip: "Diffuse light: a window on a cloudy day, or a lamp bounced off a white wall, above the camera. No lamp may show as a reflection on the card, so keep every lamp out of the camera's mirror angle.",
  },
  {
    id: 'paper',
    icon: 'file-text',
    title: 'White paper in the frame',
    text: 'Lay a sheet beside the card. It anchors white.',
    tip: 'A sheet of white paper must be in the frame; it anchors the white level.',
  },
  {
    id: 'raw',
    icon: 'image',
    title: 'RAW if available',
    text: 'ProRAW or DNG keeps dark colours true.',
    tip: 'RAW (ProRAW or DNG) is preferred when your phone offers it and the app reads it; otherwise use the unprocessed JPEG.',
  },
];

/** The wide tips: how the card is held, and how many photos. */
export const PHOTO_WIDE: readonly Tip[] = [
  {
    id: 'exposure',
    icon: 'eye',
    title: 'White not glaring',
    text: 'Press and hold a white strip, then slide the brightness down.',
    tip: EXPOSURE_NOTE,
  },
  {
    id: 'flat',
    icon: 'ruler',
    title: 'Card upright and flat, straight on',
    text: `Front side (the word FRONT), camera level, the card filling most of the frame. ${CARD_BACKING}`,
    tip: `Take the photo straight on: the camera level with the card and square to it, the card filling most of the frame. ${FRONT_NOTE} ${CARD_BACKING}`,
  },
  {
    id: 'many',
    icon: 'camera',
    title: 'One photo or more',
    text: PHOTO_COUNT,
    tip: 'Take extra photos from slightly different positions: each patch is combined from all of them (a robust average, a reading spoiled by glare or light from behind is set aside) and the spread between the photos is shown.',
  },
];

export function TipTile({
  tip,
  extra,
}: {
  tip: Tip;
  /** a line after the text (the paper tile says when the set requires it) */
  extra?: string;
}) {
  return (
    <div className="cal-tip" data-tip={tip.tip} data-testid={`tip-${tip.id}`}>
      <span className="ic">
        <Icon name={tip.icon} size={20} />
      </span>
      <div>
        <b>{tip.title}</b>
        <p>
          {tip.text}
          {extra && <strong> {extra}</strong>}
        </p>
      </div>
    </div>
  );
}

/** Three camera positions in front of the card (decoration for "2 or more photos"). */
export function CameraPositions() {
  const cam = (x: number, y: number, r: number) => (
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      <rect x={-13} y={-9} width={26} height={18} rx={4} className="cam" />
      <circle r={4} className="lens" />
    </g>
  );
  return (
    <figure className="cal-cams">
      <figcaption className="caps">Camera positions</figcaption>
      <svg
        viewBox="0 0 240 150"
        role="img"
        aria-label="Three camera positions in front of the card"
      >
        <text x={120} y={16} textAnchor="middle" className="lbl">
          card standing straight up
        </text>
        <rect x={86} y={24} width={68} height={30} rx={3} className="card" />
        {[0, 1, 2, 3].map((c) =>
          [0, 1].map((r) => (
            <rect
              key={`${c}${r}`}
              x={92 + c * 15}
              y={29 + r * 12}
              width={11}
              height={9}
              className="cell"
            />
          )),
        )}
        <path
          d="M100 60 L50 118 M120 60 L120 118 M140 60 L190 118"
          className="ray"
        />
        {cam(44, 126, -30)}
        {cam(120, 126, 0)}
        {cam(196, 126, 30)}
      </svg>
      <p>The same card from three nearby spots.</p>
    </figure>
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
