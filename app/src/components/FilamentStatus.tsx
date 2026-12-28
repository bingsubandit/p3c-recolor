import { LinkButton } from '../ui';
import {
  CAL_LABEL,
  calTip,
  calibratedCount,
  type CalState,
  type FilamentCal,
} from '../lib/filamentStatus';
import { printerShortName } from '../lib/setNotes';
import { Icon, type IconName } from './Icon';
import type { MixFilament } from './PalettePanel';

const ICON: Record<CalState, IconName> = {
  calibrated: 'circle-check',
  uncalibrated: 'circle-alert',
  elsewhere: 'repeat',
  reference: 'circle-check',
};

const tipOf = (c: FilamentCal) =>
  calTip(c, c.printer ? printerShortName(c.printer) : undefined);

/** Icon of a calibration state: check (green), alert (amber), arrows (blue); the state is never colour alone. */
export function CalIcon({
  state,
  size = 14,
}: {
  state: CalState;
  size?: 14 | 16;
}) {
  return (
    <span className={`calic ${state}`}>
      <Icon name={ICON[state]} size={size} />
    </span>
  );
}

/** One filament of the set with its calibration state: icon, colour and tooltip. */
export function FilamentChip({
  cal,
  filament,
}: {
  cal: FilamentCal;
  filament?: MixFilament;
}) {
  return (
    <span
      className={`calchip ${cal.state}`}
      data-state={cal.state}
      data-tip={tipOf(cal)}
      aria-label={`${cal.name}: ${CAL_LABEL[cal.state].toLowerCase()}`}
      role="img"
    >
      <b>{cal.slot}</b>
      <span
        className="dot"
        style={{ background: filament?.hex ?? '#888888' }}
      />
      {cal.name}
      <CalIcon state={cal.state} />
    </span>
  );
}

/** The set as a strip of dots, each with its state glyph (palette header, status bar). */
export function FilamentDots({
  cal,
  filaments,
}: {
  cal: FilamentCal[];
  filaments: MixFilament[];
}) {
  return (
    <span className="caldots" role="list" aria-label="Filament calibration">
      {cal.map((c) => (
        <span
          key={c.slot}
          role="listitem"
          className={`caldot ${c.state}`}
          data-tip={tipOf(c)}
          aria-label={`${c.name}: ${CAL_LABEL[c.state].toLowerCase()}`}
        >
          <span
            className="dot"
            style={{
              background:
                filaments.find((f) => f.slot === c.slot)?.hex ?? '#888888',
            }}
          />
          <CalIcon state={c.state} />
        </span>
      ))}
    </span>
  );
}

/** "3 of 5 filaments calibrated" with the dots and a link to calibrate the rest. */
export function CalCount({
  cal,
  filaments,
  onCalibrate,
  dots = true,
}: {
  cal: FilamentCal[];
  filaments: MixFilament[];
  onCalibrate: () => void;
  /** show the dots strip too (off where a chip already shows it) */
  dots?: boolean;
}) {
  const n = calibratedCount(cal);
  const all = n === cal.length;
  return (
    <span className="calcount" data-testid="cal-count">
      <span className={`calsum ${all ? 'calibrated' : 'uncalibrated'}`}>
        <CalIcon state={all ? 'calibrated' : 'uncalibrated'} />
        {n} of {cal.length} filaments calibrated
      </span>
      {dots && <FilamentDots cal={cal} filaments={filaments} />}
      {!all && (
        <LinkButton onClick={onCalibrate}>Calibrate the rest</LinkButton>
      )}
    </span>
  );
}
