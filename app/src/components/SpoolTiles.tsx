import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { darkHex, getDarkVersion, subscribeDark } from '../lib/calibratedDark';
import { tdSourceLabel, tdText } from '../lib/filaments/filamentcolors';
import { mixFilaments, type SetFilament } from '../lib/filaments';
import { findPrinterModel } from '../lib/printers/catalogue';
import { displayHex, getTableEpoch, subscribeTable } from '../lib/optimizer';
import { MAX_PHYSICAL_FILAMENTS, maxFilaments } from '../lib/printers/slots';
import * as Sets from '../lib/sets';
import type { Ring } from '../lib/setupStatus';
import type { AppWarning, WarningAction } from '../lib/warnings';
import { shortDate } from '../lib/userState/fileStatus';
import { printerShortName } from '../lib/setNotes';
import { FilamentPicker } from './FilamentPicker';
import { SpoolMenu, type SpoolSay } from './SpoolMenu';
import { Button, Dialog, Icon } from '../ui';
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
  onSay = () => undefined,
  elsewhere = [],
  onTransparentAdded,
}: {
  /** the user put a transparent filament where there was none */
  onTransparentAdded?: (kind: 'clear' | 'tinted') => void;
  /** what the spool menu did, for the message */
  onSay?: SpoolSay;
  /** slots calibrated on another printer, with that printer */
  elsewhere?: readonly { slot: number; printer?: string }[];
  rings: readonly Ring[];
  /** the warnings: the spools they concern carry their mark */
  warnings?: readonly AppWarning[];
  /** a warning's action: open this slot's picker, or add a spool (no slot) */
  request?: WarningAction | null;
}) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  useSyncExternalStore(subscribeTable, getTableEpoch);
  useSyncExternalStore(subscribeDark, getDarkVersion);
  const printer = Sets.activePrinter();
  const set = Sets.activeSet();
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // an edit that would leave a calibration behind: is it the same spool?
  const [asking, setAsking] = useState<{ i: number; f: SetFilament } | null>(
    null,
  );
  const status = Sets.shownStatus(set);
  const n = set.filaments.length;
  const model = printer.template
    ? undefined
    : findPrinterModel(printer.modelId ?? 'bambu-p3c');
  const max = model ? maxFilaments(model) : MAX_PHYSICAL_FILAMENTS;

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
  const added = (i: number, f: SetFilament) => {
    if (f.transparency && !set.filaments[i]?.transparency)
      onTransparentAdded?.(f.transparency.kind);
  };
  const replace = (i: number, f: SetFilament) => {
    added(i, f);
    return Sets.editActiveSet((fs) =>
      fs.map((x, k) => (k === i ? f : x)),
    ).catch(fail);
  };
  const apply = (i: number, f: SetFilament) => {
    setOpen(null);
    if (Sets.losesCalibration(i, f)) setAsking({ i, f });
    else void replace(i, f);
  };
  const answer = (same: boolean) => {
    if (!asking) return;
    setAsking(null);
    if (same) {
      added(asking.i, asking.f);
      Sets.keepSpool(asking.i, asking.f).catch(fail);
    } else void replace(asking.i, asking.f);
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
          const other = elsewhere.find((x) => x.slot === i + 1)?.printer;
          const on =
            ring === 'solid' && other
              ? `calibrated on a ${printerShortName(other)}`
              : null;
          const state = ring === 'solid' ? 'calibrated' : 'estimate';
          const reference = state === 'calibrated' && status[i]?.reference;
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
          const only = f.calibrationOnly ? 'Not in mixes' : null;
          const marked = warnings.filter((w) => w.slots.includes(i + 1));
          // a see-through filament shows as its own wall prints, once the table has it
          const solo = { slots: [i + 1], ratios: [1] };
          const dark = f.transparency ? darkHex(solo) : undefined;
          return (
            <li key={i} data-testid="spool">
              <Button
                variant="quiet"
                row
                className={only ? 'tile only' : 'tile'}
                aria-label={`Slot ${i + 1}: ${f.name}${f.brand ? `, ${f.brand}` : ''}, ${reference ? 'used as reference' : (on ?? state)}${only ? ', not used in mixes' : ''}${marked.map((w) => `. Warning: ${w.text.replace(/\.$/, '')}`).join('')}. Change filament`}
                data-tip={[
                  only && 'Calibration card only',
                  reference
                    ? 'Used as reference'
                    : state === 'calibrated'
                      ? `Calibrated${when}`
                      : 'Estimate',
                  on && !reference && `On a ${printerShortName(other!)}`,
                  f.material,
                  td,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onClick={() => setOpen(i)}
              >
                <Spool
                  hex={dark ? displayHex(solo) : f.hex}
                  dark={dark}
                  ring={ring}
                  size={56}
                />
                {marked.length > 0 && (
                  <span className="mark" data-testid={`slot-warn-${i + 1}`}>
                    <StatusSymbol kind="warn" tone="warn" />
                  </span>
                )}
                <span className="name">{f.name}</span>
                <small className="ui-field-hint">
                  {only && <Icon name="ban" size={14} />}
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
          menu={
            <SpoolMenu
              filament={set.filaments[open]}
              onSay={onSay}
              onDone={() => setOpen(null)}
            />
          }
        />
      )}
      {asking && (
        <Dialog
          question
          title="Same spool?"
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button onClick={() => answer(false)}>New spool</Button>
              <Button variant="main" onClick={() => answer(true)}>
                Keep calibration
              </Button>
            </>
          }
        >
          <p>
            {set.filaments[asking.i]?.name} is calibrated. Is {asking.f.name}{' '}
            that spool?
          </p>
        </Dialog>
      )}
    </section>
  );
}
