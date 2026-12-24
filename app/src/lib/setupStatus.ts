// What the setup chip says about the loaded setup: one ring per filament, a symbol with a few words, and the main
// action inside Setup. When several states apply the order is: not saved, updating, calibration not in use, rough
// estimate, calibrated on another printer, then how many filaments are calibrated.
import type { FilamentCal } from './filamentStatus';

export type Ring = 'solid' | 'dashed';
export type SetupKind =
  | 'not-saved'
  | 'updating'
  | 'not-in-use'
  | 'rough'
  | 'elsewhere'
  | 'estimate'
  | 'partial'
  | 'apart'
  | 'calibrated';
export type Tone = 'ok' | 'warn' | 'mute';
export type SymbolKind =
  'estimate' | 'partial' | 'done' | 'elsewhere' | 'working' | 'warn' | 'stop';

export interface SetupAction {
  kind: 'calibrate' | 'stop' | 'retry' | 'save';
  label: string;
}

export interface SetupSpool {
  /** which filament this is, whatever slot it is in */
  key: string;
  slot: number;
  name: string;
  ring: Ring;
}

export interface SetupStatus {
  kind: SetupKind;
  setName: string;
  words: string;
  symbol: SymbolKind;
  tone: Tone;
  spools: SetupSpool[];
  action: SetupAction | null;
}

export interface SetupInput {
  setName: string;
  cal: readonly FilamentCal[];
  /** one per entry of `cal`: which filament it is, whatever slot it is in */
  keys: readonly string[];
  /** the browser could not store something */
  notSaved: boolean;
  /** colours are being worked out; `progress` 0 to 1 when known */
  updating: { progress: number | null } | null;
  /** fits are stored that the colours in use do not include */
  notInUse: boolean;
  /** the full estimate failed */
  rough: boolean;
  /** short name of the other printer the calibrations were made on */
  calibratedOn?: string;
  /** every filament has a calibration, but never measured together */
  apart: boolean;
  /** rings of the last state that was not updating, by filament key */
  lastRings?: ReadonlyMap<string, Ring>;
}

export function setupStatus(input: SetupInput): SetupStatus {
  const { cal, updating } = input;
  const missing = cal.filter((c) => c.state === 'uncalibrated');
  const done = cal.length - missing.length;
  const spools = cal.map((c, i): SetupSpool => {
    const key = input.keys[i];
    const now: Ring = c.state === 'uncalibrated' ? 'dashed' : 'solid';
    const ring = updating
      ? (input.lastRings?.get(key) ?? (input.lastRings ? 'dashed' : now))
      : now;
    return { key, slot: c.slot, name: c.name, ring };
  });
  const calibrate = (label: string): SetupAction => ({
    kind: 'calibrate',
    label,
  });
  const next =
    done === 0
      ? calibrate('Calibrate')
      : missing.length === 1
        ? calibrate(`Calibrate ${missing[0].name}`)
        : missing.length
          ? calibrate('Calibrate')
          : calibrate('Recalibrate');
  const make = (
    kind: SetupKind,
    words: string,
    symbol: SymbolKind,
    tone: Tone,
    action: SetupAction | null,
  ): SetupStatus => ({
    kind,
    setName: input.setName,
    words,
    symbol,
    tone,
    spools,
    action,
  });
  const retry: SetupAction = { kind: 'retry', label: 'Try again' };

  if (input.notSaved)
    return make('not-saved', 'Not saved', 'warn', 'warn', {
      kind: 'save',
      label: 'Save file',
    });
  if (updating) {
    const pct =
      updating.progress === null
        ? ''
        : ` ${Math.round(updating.progress * 100)}%`;
    return make(
      'updating',
      `Updating${pct}`,
      'working',
      'mute',
      updating.progress === null ? null : { kind: 'stop', label: 'Stop' },
    );
  }
  if (input.notInUse)
    return make('not-in-use', 'Calibration not in use', 'warn', 'warn', retry);
  if (input.rough)
    return make('rough', 'Rough estimate', 'warn', 'warn', retry);
  if (input.calibratedOn && done > 0)
    return make(
      'elsewhere',
      `Calibrated on a ${input.calibratedOn}`,
      'elsewhere',
      'warn',
      calibrate('Calibrate on this printer'),
    );
  if (done === 0) return make('estimate', 'Estimate', 'estimate', 'warn', next);
  if (missing.length)
    return make(
      'partial',
      `${done} of ${cal.length} calibrated`,
      'partial',
      'warn',
      next,
    );
  if (input.apart)
    return make(
      'apart',
      'Calibrated separately',
      'partial',
      'warn',
      calibrate('Calibrate together'),
    );
  return make('calibrated', 'Calibrated', 'done', 'ok', next);
}
