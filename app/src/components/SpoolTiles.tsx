import { useState, useSyncExternalStore } from 'react';
import { tdSourceLabel, tdText } from '../lib/filaments/filamentcolors';
import { mixFilaments, type SetFilament } from '../lib/filaments';
import { findPrinterModel } from '../lib/printers/catalogue';
import {
  MAX_PHYSICAL_FILAMENTS,
  aboveShippedNote,
  maxFilaments,
} from '../lib/printers/slots';
import * as Sets from '../lib/sets';
import type { Ring } from '../lib/setupStatus';
import { shortDate } from '../lib/userState/fileStatus';
import { FilamentPicker } from './FilamentPicker';
import { Button, Icon } from '../ui';
import { Spool } from '../ui/Spool';
import { StatusSymbol } from './StatusSymbol';

/**
 * The spools of the active set in head order. A spool opens the picker, where it is changed or removed; the last
 * tile adds one.
 */
export function SpoolTiles({ rings }: { rings: readonly Ring[] }) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const printer = Sets.activePrinter();
  const set = Sets.activeSet();
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const status = Sets.shownStatus(set);
  const n = set.filaments.length;
  const model = printer.template
    ? undefined
    : findPrinterModel(printer.modelId ?? 'bambu-p3c');
  const max = model ? maxFilaments(model) : MAX_PHYSICAL_FILAMENTS;
  const note = model ? aboveShippedNote(model, n) : null;

  const fail = (e: unknown) => setMsg(String((e as Error).message ?? e));
  const add = () => {
    setMsg(null);
    Sets.setFilamentCount(n + 1).then(() => setOpen(n), fail);
  };
  const mixing = mixFilaments(set);
  const reserved = mixing.length < n;
  const keep = (slot: number, on: boolean) => {
    setMsg(null);
    Sets.setCalibrationOnly(slot, on).catch(fail);
  };
  const apply = (i: number, f: SetFilament) => {
    setOpen(null);
    Sets.editActiveSet((fs) => fs.map((x, k) => (k === i ? f : x))).catch(fail);
  };
  const remove = (i: number) => {
    setOpen(null);
    Sets.setupStep('Remove filament', () =>
      Sets.editActiveSet((fs) => fs.filter((_, k) => k !== i)),
    ).catch(fail);
  };

  return (
    <section aria-label="Filaments">
      <ol className="tiles">
        {set.filaments.map((f, i) => {
          const ring = rings[i] ?? 'dashed';
          const state = ring === 'solid' ? 'calibrated' : 'estimate';
          const fitted = status[i]?.fittedAt;
          const when = !fitted
            ? ''
            : fitted === 'built-in'
              ? ' (shipped fit)'
              : ` ${shortDate(fitted)}`;
          const td =
            f.td !== undefined && tdSourceLabel(f.tdSource)
              ? `${tdText(f.td, f.tdAtLeast)} · ${tdSourceLabel(f.tdSource)}`
              : null;
          const only = f.calibrationOnly ? 'Not mixed' : null;
          return (
            <li key={i} data-testid="spool">
              <Button
                variant="quiet"
                row
                className={only ? 'tile only' : 'tile'}
                aria-label={`Slot ${i + 1}: ${f.name}${f.brand ? `, ${f.brand}` : ''}, ${state}${only ? ', for calibration only, not mixed' : ''}. Change filament`}
                data-tip={[
                  only && 'On the calibration card, never mixed into a model',
                  state === 'calibrated' ? `Calibrated${when}` : 'Estimate',
                  f.material,
                  td,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onClick={() => setOpen(i)}
              >
                <Spool hex={f.hex} ring={ring} size={56} />
                <span className="name">{f.name}</span>
                <small className="ui-field-hint">
                  {only || f.brand || f.material || ' '}
                </small>
              </Button>
              {td && (
                <span className="vh" data-testid={`slot-td-${i + 1}`}>
                  {td}
                </span>
              )}
            </li>
          );
        })}
        <li>
          <Button
            variant="quiet"
            row
            className="tile add"
            aria-label="Add filament"
            disabled={n >= max}
            onClick={add}
          >
            <span className="plus">
              <Icon name="plus" size={20} />
            </span>
            <span className="name">Add</span>
          </Button>
        </li>
      </ol>
      {n === 1 && <p className="note ppnote">Add a second spool to mix.</p>}
      {reserved && mixing.length === 1 && (
        <p className="note ppnote" role="status" data-testid="few-to-mix">
          Only {mixing[0].name} is left to mix. Free another spool from
          calibration only, or add one, to get mixed colours.
        </p>
      )}
      {note && (
        <p className="note ppnote" role="note" data-testid="above-shipped">
          <StatusSymbol kind="warn" tone="warn" />
          <span>{note}</span>
        </p>
      )}
      {Sets.setupProblems().map((p) => (
        <p className="note ppnote" key={p} role="alert">
          <StatusSymbol kind="stop" tone="bad" />
          <span>{p}</span>
        </p>
      ))}
      {msg && (
        <p className="note ppnote" role="status">
          {msg}
        </p>
      )}
      {open !== null && set.filaments[open] && (
        <FilamentPicker
          slot={open + 1}
          current={set.filaments[open]}
          canRemove={n > 1}
          onApply={(f) => apply(open, f)}
          onRemove={() => remove(open)}
          lastToMix={mixing.length === 1 && mixing[0] === set.filaments[open]}
          onCalibrationOnly={(on) => keep(set.filaments[open].slot, on)}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
