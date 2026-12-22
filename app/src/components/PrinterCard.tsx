import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  listPrinterModels,
  findPrinterModel,
  usableSize,
} from '../lib/printers/catalogue';
import {
  MAX_PHYSICAL_SLOTS,
  P3C_ID,
  slotRolesOf,
  type SlotRole,
  parseTemplate3mf,
  profileFromTemplate,
} from '../lib/printers';
import { switchNote } from '../lib/printers/slots';
import * as Sets from '../lib/sets';

const OTHER = '__other';

/** Printer card: pick a Bambu model (default P3C) or use your own project as the printer. */
export function PrinterCard() {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const printer = Sets.activePrinter();
  const [upload, setUpload] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const models = [...listPrinterModels()].sort(
    (a, b) => +(b.id === P3C_ID) - +(a.id === P3C_ID),
  );
  const uploaded = Sets.allPrinters().filter((p) => p.template);
  const model = printer.template
    ? undefined
    : findPrinterModel(printer.modelId ?? 'bambu-p3c');
  const isP3C = !printer.template && (printer.modelId ?? P3C_ID) === P3C_ID;
  const roles = slotRolesOf(printer);
  const hasOther = roles.some((r) => r !== 'colour');
  const [advOpen, setAdvOpen] = useState(hasOther);
  useEffect(() => {
    if (hasOther) setAdvOpen(true);
  }, [hasOther]);
  const setHeads = (n: number, rs: SlotRole[]) =>
    void Sets.setupStep('Change print heads', async () => {
      await Sets.setP3cHeads(n, { roles: rs });
      if (n === 5 && !rs.includes('other')) await Sets.followFilamentCount();
    });
  const onHeads = (raw: string) => {
    const n = Math.max(1, Math.min(MAX_PHYSICAL_SLOTS, Math.floor(+raw) || 1));
    setHeads(
      n,
      Array.from({ length: n }, (_, i) =>
        // an existing head keeps its role; a new head is for colour only while a filament is there to fill it
        i < printer.physicalSlots
          ? roles[i]
          : i < Sets.activeSet().filaments.length
            ? 'colour'
            : 'other'),
    );
  };
  const toggleRole = (i: number) =>
    setHeads(
      printer.physicalSlots,
      roles.map((r, k) =>
        k === i ? (r === 'colour' ? 'other' : 'colour') : r,
      ),
    );
  const value = upload
    ? OTHER
    : printer.template
      ? printer.id
      : (model?.id ?? 'bambu-p3c');

  const onTemplate = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null);
    try {
      const t = await parseTemplate3mf(await f.arrayBuffer());
      await Sets.addPrinter(
        profileFromTemplate(Sets.newId('printer'), t),
        true,
      );
      setUpload(false);
      setMsg(
        t.info.supportsMixed
          ? `Using "${t.info.printerName}" from ${f.name}.`
          : `Using "${t.info.printerName}", but this project has no mixed-filament settings: its Bambu Studio may not support mixed filaments.`,
      );
    } catch (e) {
      setMsg(`Could not read template: ${(e as Error).message}`);
    }
  };

  const choose = (v: string) => {
    setMsg(null);
    if (v === OTHER) return setUpload(true);
    setUpload(false);
    if (uploaded.some((p) => p.id === v)) void Sets.selectPrinter(v);
    else
      void Sets.setupStep('Change printer', async () => {
        await Sets.selectModel(v);
        await Sets.followFilamentCount();
      });
  };

  const [w, d] = model ? usableSize(model) : [0, 0];
  return (
    <section className="panel printercard" aria-label="Printer">
      <h2>Printer</h2>
      <label className="field">
        Printer model
        <select
          aria-label="Printer model"
          value={value}
          onChange={(e) => choose(e.target.value)}
        >
          <optgroup label="Bambu Lab">
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name.replace(/^Bambu Lab /, '')}
              </option>
            ))}
          </optgroup>
          {uploaded.length > 0 && (
            <optgroup label="From your projects">
              {uploaded.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          <option value={OTHER}>Other / upload my project…</option>
        </select>
      </label>
      {isP3C && !upload && (
        <>
          <label className="field">
            Print heads (filament slots)
            <input
              type="number"
              min={1}
              max={MAX_PHYSICAL_SLOTS}
              aria-label="Print heads"
              value={printer.physicalSlots}
              onChange={(e) => onHeads(e.target.value)}
            />
          </label>
          <p className="note" data-testid="heads-note">
            Each head holds one spool. Your set’s filaments go into heads 1, 2,
            3… in order. If a head in the middle holds something else (support,
            a spare), mark it under Advanced.
          </p>
          <details
            className="heads-advanced"
            data-testid="heads-advanced"
            open={advOpen}
            onToggle={(e) => setAdvOpen(e.currentTarget.open)}
          >
            <summary>Advanced: a head in the middle is not for colour</summary>
            <p className="note">
              Press a head to switch it between colour and not for colour; a
              head that is not for colour is skipped when the filaments are
              placed.
            </p>
            <div className="slot-roles" role="group" aria-label="Slot roles">
              {roles.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  className={
                    'ghost small role-chip' + (r === 'colour' ? ' on' : '')
                  }
                  aria-label={`Slot ${i + 1} use for colours`}
                  aria-pressed={r === 'colour'}
                  onClick={() => toggleRole(i)}
                >
                  {i + 1} {r === 'colour' ? 'colour' : 'not for colour'}
                </button>
              ))}
            </div>
          </details>
        </>
      )}
      {model && !upload && (
        <>
          <dl className="facts">
            <dt>Print area</dt>
            <dd>
              {Math.round(w)} × {Math.round(d)} mm
            </dd>
            <dt>Nozzle</dt>
            <dd>
              {model.nozzleDiameters.includes('0.4')
                ? '0.4 mm'
                : `${model.nozzleDiameters[0]} mm`}
            </dd>
          </dl>
          <p className="note" data-testid="switch-note">
            {switchNote(model)}
          </p>
        </>
      )}
      {printer.template && !upload && (
        <>
          {printer.info && (
            <p className="note">
              Your project: {printer.info.printerName}
              {printer.info.inherits
                ? ` (from ${printer.info.inherits})`
                : ''}, {printer.info.application}, {printer.info.filamentCount}{' '}
              filaments in the project. Its settings are used for the export.
            </p>
          )}
          <div className="inline">
            <label className="field grow">
              Filament slots (heads or AMS slots)
              <input
                type="number"
                min={1}
                max={32}
                aria-label="Filament slots"
                value={printer.physicalSlots}
                onChange={(e) =>
                  void Sets.addPrinter({
                    ...printer,
                    physicalSlots: Math.max(
                      1,
                      Math.min(32, Math.floor(+e.target.value) || 1),
                    ),
                  })
                }
              />
            </label>
            <button
              className="ghost small"
              onClick={() => void Sets.deletePrinter(printer.id)}
            >
              Remove printer
            </button>
          </div>
        </>
      )}
      {upload && (
        <label className="field">
          Empty project saved from your printer in Bambu Studio (.3mf)
          <input
            type="file"
            accept=".3mf"
            aria-label="Printer template 3mf"
            onChange={(e) => {
              void onTemplate(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      )}
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}
