import { useState, useSyncExternalStore } from 'react';
import {
  listPrinterModels,
  findPrinterModel,
  usableSize,
} from '../lib/printers/catalogue';
import { P3C_ID, parseTemplate3mf, profileFromTemplate } from '../lib/printers';
import { switchNote } from '../lib/printers/slots';
import * as Sets from '../lib/sets';
import { Button, Field, FileButton, SelectField } from '../ui';

const OTHER = '__other';

/** Pick a Bambu model (default P3C) or use your own project as the printer. */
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
    else void Sets.selectModel(v);
  };

  const [w, d] = model ? usableSize(model) : [0, 0];
  return (
    <div className="printercard">
      <Field label="Printer model">
        <SelectField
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
        </SelectField>
      </Field>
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
          {model.architecture !== 'tool-changer' && (
            <p className="note" data-testid="switch-note">
              {switchNote(model)}
            </p>
          )}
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
          <Button
            size="sm"
            onClick={() => void Sets.deletePrinter(printer.id)}
          >
            Remove printer
          </Button>
        </>
      )}
      {upload && (
        <Field label="Empty project saved from your printer in Bambu Studio (.3mf)">
          <FileButton
            accept=".3mf"
            aria-label="Printer template 3mf"
            onChange={(e) => {
              void onTemplate(e.target.files?.[0]);
              e.target.value = '';
            }}
          >
            Choose project…
          </FileButton>
        </Field>
      )}
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
