import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
import type { AppWarning, WarningAction } from '../lib/warnings';
import { shortDate } from '../lib/userState/fileStatus';
import { FilamentPicker } from './FilamentPicker';
import { Button, Icon } from '../ui';
import { Spool } from '../ui/Spool';
import { StatusSymbol } from './StatusSymbol';

/**
 * The spools of the active set in head order. A spool opens the picker, where it is changed or removed; the last
 * tile adds one.
 */
export function SpoolTiles({
  rings,
  warnings = [],
  request,
}: {
  rings: readonly Ring[];
  /** the warnings: the spools they concern carry their mark */
  warnings?: readonly AppWarning[];
  /** a warning's action: open this slot's picker, or add a spool (no slot) */
  request?: WarningAction | null;
}) {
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
  // once per request (each click makes a new object)
  const done = useRef<WarningAction | null>(null);
  useEffect(() => {
    if (!request || done.current === request) return;
    done.current = request;
    if (request.slot) setOpen(request.slot - 1);
    else add();
  });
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
          const marked = warnings.filter((w) => w.slots.includes(i + 1));
          return (
            <li key={i} data-testid="spool">
              <Button
                variant="quiet"
                row
                className={only ? 'tile only' : 'tile'}
                aria-label={`Slot ${i + 1}: ${f.name}${f.brand ? `, ${f.brand}` : ''}, ${state}${only ? ', for calibration only, not mixed' : ''}${marked.map((w) => `. Warning: ${w.text.replace(/\.$/, '')}`).join('')}. Change filament`}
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
                {marked.length > 0 && (
                  <span className="mark" data-testid={`slot-warn-${i + 1}`}>
                    <StatusSymbol kind="warn" tone="warn" />
                  </span>
                )}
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
