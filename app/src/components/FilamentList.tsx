import { useState, useSyncExternalStore, type ReactNode } from 'react';
import * as Cal from '../lib/calibration/store';
import { PRESETS, type SetFilament } from '../lib/filaments';
import { colourSlotCount } from '../lib/printers';
import { findPrinterModel } from '../lib/printers/catalogue';
import { aboveShippedNote, maxFilaments } from '../lib/printers/slots';
import * as Sets from '../lib/sets';
import { tdSourceLabel, tdText } from '../lib/filaments/filamentcolors';
import { FilamentPicker } from './FilamentPicker';

/** Numbered filament slots of the active set, like Bambu Studio's: count, per-slot picker, saved sets. */
export function FilamentList({
  advanced,
  onCalibrate,
}: {
  advanced?: ReactNode;
  onCalibrate?: () => void;
}) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  useSyncExternalStore(Cal.subscribe, Cal.getVersion);
  const printer = Sets.activePrinter();
  const set = Sets.activeSet();
  const [open, setOpen] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const status = Sets.calibrationStatus(set);
  const n = set.filaments.length;
  const nCal = status.filter((x) => x.calibrated).length;
  const model = printer.template
    ? undefined
    : findPrinterModel(printer.modelId ?? 'bambu-p3c');
  const max = printer.fixedSlots
    ? colourSlotCount(printer)
    : model
      ? maxFilaments(model)
      : printer.physicalSlots;
  const note = model && !printer.fixedSlots ? aboveShippedNote(model, n) : null;

  const fail = (e: unknown) => setMsg(String((e as Error).message ?? e));
  const count = (k: number) => {
    setMsg(null);
    Sets.setFilamentCount(k).then(() => {
      if (k > n) setOpen(k - 1);
    }, fail);
  };
  const apply = (i: number, f: SetFilament) => {
    setOpen(null);
    Sets.editActiveSet((fs) => fs.map((x, k) => (k === i ? f : x))).catch(fail);
  };
  const remove = (i: number) => {
    setOpen(null);
    Sets.setupStep('Remove filament', async () => {
      await Sets.editActiveSet((fs) => fs.filter((_, k) => k !== i));
      await Sets.followFilamentCount();
    }).catch(fail);
  };
  const useSet = async (label: string, fn: () => Promise<unknown>) => {
    setMenu(false);
    setMsg(null);
    try {
      await Sets.setupStep(label, async () => {
        await fn();
        await Sets.followFilamentCount();
      });
    } catch (e) {
      fail(e);
    }
  };

  const savedSets = Sets.allSets();
  const starts = PRESETS.filter((p) => !p.builtin);
  return (
    <section className="panel filaments" aria-label="Filaments">
      <div className="listhead">
        <h2>Filaments</h2>
        <div className="stepper" role="group" aria-label="Number of filaments">
          <button
            className="ghost small"
            aria-label="Fewer filaments"
            disabled={n <= 1}
            onClick={() => count(n - 1)}
          >
            −
          </button>
          <output aria-live="polite" data-testid="filament-count">
            {n}
          </output>
          <button
            className="ghost small"
            aria-label="More filaments"
            disabled={n >= max}
            onClick={() => count(n + 1)}
          >
            +
          </button>
        </div>
      </div>
      <div className="setline">
        <span className="setname" data-testid="set-name">
          {set.builtin ? 'Starter set: ' : 'Your set: '}
          <b>{set.builtin ? 'Snapmaker CMYK + Overture + Bambu' : set.name}</b>
        </span>
        <button
          className="ghost small"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          Sets…
        </button>
      </div>
      {menu && (
        <div className="setmenu" role="menu" aria-label="Filament sets">
          <h4>Your sets</h4>
          <ul>
            {savedSets.map((s) => (
              <li key={s.id}>
                <button
                  role="menuitem"
                  className={`ghost small ${s.id === set.id ? 'on' : ''}`}
                  onClick={() =>
                    void useSet('Change filament set', () =>
                      Sets.selectSet(s.id),
                    )
                  }
                >
                  {s.builtin
                    ? 'CMYKW starter set (Snapmaker, Overture, Bambu)'
                    : s.name}{' '}
                  ({s.filaments.length})
                </button>
                {!s.builtin && (
                  <button
                    className="ghost small"
                    aria-label={`Delete set ${s.name}`}
                    onClick={() =>
                      void useSet('Delete filament set', () =>
                        Sets.deleteSet(s.id),
                      )
                    }
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
          <h4>Starting points (colours only)</h4>
          <ul>
            {starts.map((p) => (
              <li key={p.id}>
                <button
                  role="menuitem"
                  className="ghost small"
                  onClick={() =>
                    void useSet('Copy filament set', () =>
                      Sets.copySet(p, p.name),
                    )
                  }
                >
                  {p.name} ({p.filaments.length})
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {set.builtin && (
        <p className="note" data-testid="set-note">
          {nCal === n
            ? 'This set is calibrated. Changing a filament makes your own copy: the filaments you keep stay calibrated, the new one is an estimate until you calibrate it.'
            : 'Starter set. Colours are estimated from published values until you calibrate. Changing a filament makes your own copy.'}
        </p>
      )}
      {note && (
        <p className="note warn" role="note" data-testid="above-shipped">
          {note}
        </p>
      )}
      <ol className="slots">
        {set.filaments.map((f, i) => {
          const st = status[i];
          return (
            <li key={i}>
              <button
                className="slot"
                aria-label={`Slot ${i + 1}: ${f.name}${f.brand ? `, ${f.brand}` : ''}${st?.calibrated ? ', calibrated' : ', estimate'}. Change filament`}
                onClick={() => setOpen(i)}
              >
                <span className="slotno">{i + 1}</span>
                <span className="chip" style={{ background: f.hex }} />
                <span className="slottext">
                  <b>{f.name}</b>
                  <small>
                    {[f.brand, f.material].filter(Boolean).join(' · ') || ' '}
                  </small>
                  {f.td !== undefined && tdSourceLabel(f.tdSource) && (
                    <small data-testid={`slot-td-${i + 1}`}>
                      {tdText(f.td, f.tdAtLeast)} · {tdSourceLabel(f.tdSource)}
                    </small>
                  )}
                </span>
                <span className={`mark ${st?.calibrated ? 'cal' : 'est'}`}>
                  {st?.calibrated ? '✓ calibrated' : 'estimate'}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {onCalibrate && (
        <p className="ppnote quiet" data-testid="cal-summary">
          <span>
            <b data-testid="set-cal-count">
              {nCal} of {n} calibrated
            </b>
            . Calibration is optional. Colours are predicted either way.
          </span>
          <button type="button" className="ui-btn" onClick={onCalibrate}>
            Calibrate…
          </button>
        </p>
      )}
      {open !== null && set.filaments[open] && (
        <FilamentPicker
          slot={open + 1}
          current={set.filaments[open]}
          canRemove={n > 1}
          onApply={(f) => apply(open, f)}
          onRemove={() => remove(open)}
          onClose={() => setOpen(null)}
        />
      )}
      {advanced && (
        <details className="setupadv">
          <summary>Advanced</summary>
          {advanced}
        </details>
      )}
      {Sets.setupProblems().map((p) => (
        <div className="error" key={p} role="alert">
          {p}
        </div>
      ))}
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}
