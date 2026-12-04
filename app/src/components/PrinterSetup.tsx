import { isDebug } from '../lib/debug';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import * as Cal from '../lib/calibration/store';
import {
  DEFAULT_TD,
  PRESETS,
  estimateBakeSeconds,
  filamentRoles,
  photonsFor,
  recipePlanFor,
  type FilamentSet,
  type SetFilament,
} from '../lib/filaments';
import { parseTemplate3mf, profileFromTemplate } from '../lib/printers';
import * as Sets from '../lib/sets';
import { saveFile } from '../lib/download';
import { CalibrationStatus } from './CalibrationStatus';
import { Section } from './Section';

const workersNow = () =>
  Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));

const fmtSeconds = (s: number) =>
  s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`;

/** Printer profile, filament list and color-table build. Works for any filament count. */
export function PrinterSetup({ photons: bakePhotons }: { photons?: number }) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  useSyncExternalStore(Cal.subscribe, Cal.getVersion);
  const printer = Sets.activePrinter();
  const set = Sets.activeSet();
  // local draft so typing is never lost to the async activation; saved on every change
  const [draft, setDraft] = useState<FilamentSet>(set);
  const lastId = useRef(set.id);
  useEffect(() => {
    if (lastId.current !== set.id) {
      lastId.current = set.id;
      setDraft(set);
    }
    // a fit stamps stable ids on the stored filaments; keep them in the draft so the next edit retains them
    setDraft((d) =>
      d.filaments.some((f, i) => f.id !== set.filaments[i]?.id)
        ? {
            ...d,
            filaments: d.filaments.map((f, i) =>
              set.filaments[i]?.id ? { ...f, id: set.filaments[i].id } : f,
            ),
          }
        : d,
    );
  }, [set]);
  const [msg, setMsg] = useState<string | null>(null);
  const [upload, setUpload] = useState(false);
  const [progress, setProgress] = useState<{
    stage: string;
    frac: number;
  } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const importIn = useRef<HTMLInputElement>(null);

  const problems = Sets.setupProblems();
  const roles = filamentRoles(draft.filaments);
  const plan = recipePlanFor(set, printer.maxMixComponents);
  const workers = workersNow();
  const photons = photonsFor(plan.count, workers);
  const calibrated = Cal.currentCalibration();
  const quick = Sets.isQuickTable();

  const update = useCallback((next: FilamentSet) => {
    setDraft(next);
    void Sets.saveSet(next, true).catch((e) => setMsg(String(e.message ?? e)));
  }, []);
  const setFil = (i: number, patch: Partial<SetFilament>) =>
    update({
      ...draft,
      filaments: draft.filaments.map((f, k) =>
        k === i ? { ...f, ...patch } : f,
      ),
    });

  const rebuild = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setMsg(null);
    setProgress({ stage: 'Preparing optics', frac: 0 });
    try {
      const b = await Sets.rebuildActiveTable({
        workers,
        photons: bakePhotons,
        signal: ac.signal,
        onOptics: (d, t) =>
          setProgress({ stage: 'Preparing optics', frac: d / t }),
        onProgress: (d, t) => setProgress({ stage: 'Baking', frac: d / t }),
      });
      setMsg(`Built ${b.plan.count} recipes (uncalibrated optics).`);
    } catch (e) {
      const er = e as Error;
      setMsg(er.name === 'AbortError' ? 'Cancelled.' : `Failed: ${er.message}`);
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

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

  const exportJson = async () => {
    try {
      const r = await saveFile(
        'p3c_recolor_setup.json',
        Sets.exportSetup(),
        'application/json',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      const er = e as { code?: string; message?: string };
      setMsg(er.code === 'declined' ? 'Cancelled.' : `Failed: ${er.message}`);
    }
  };

  return (
    <Section
      title="Printer & filaments"
      aside={`${set.filaments.length} filaments${set.builtin ? '' : ' · custom'}`}
    >
      <label className="field">
        Printer
        <select
          aria-label="Printer profile"
          value={printer.id}
          onChange={(e) => void Sets.selectPrinter(e.target.value)}
        >
          {Sets.allPrinters().map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.physicalSlots} slots)
            </option>
          ))}
        </select>
      </label>
      {printer.info && (
        <p className="note">
          Template: {printer.info.printerName}
          {printer.info.inherits
            ? ` (from ${printer.info.inherits})`
            : ''}, {printer.info.application}, {printer.info.filamentCount}{' '}
          filaments in the project.
        </p>
      )}
      {!printer.builtin && (
        <div className="inline">
          <label className="field grow">
            Physical slots (heads / AMS slots)
            <input
              type="number"
              min={1}
              max={32}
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
      )}
      {upload ? (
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
      ) : (
        <button className="ghost small" onClick={() => setUpload(true)}>
          Add printer from Bambu Studio project…
        </button>
      )}

      <label className="field">
        Filament set
        <select
          aria-label="Filament set"
          value={set.id}
          onChange={(e) => void Sets.selectSet(e.target.value)}
        >
          {Sets.allSets().map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Start from a preset
        <select
          aria-label="Preset"
          value=""
          onChange={(e) => {
            const p = PRESETS.find((x) => x.id === e.target.value);
            if (!p) return;
            if (p.builtin) void Sets.selectSet(p.id);
            else void Sets.copySet(p, p.name);
          }}
        >
          <option value="">Choose…</option>
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.filaments.length})
            </option>
          ))}
        </select>
      </label>

      {set.builtin ? (
        <>
          <p className="note">
            Built-in CMYKW set with the fitted color model (Snapmaker C/M/Y,
            Overture Black, Bambu White). Make a copy to change filaments.
          </p>
          <button
            className="ghost small"
            onClick={() => void Sets.copySet(set)}
          >
            Customize a copy…
          </button>
        </>
      ) : (
        <div className="filaments">
          <label className="field">
            Set name
            <input
              aria-label="Set name"
              value={draft.name}
              onChange={(e) => update({ ...draft, name: e.target.value })}
            />
          </label>
          {draft.filaments.map((f, i) => (
            <div className="filrow" key={i}>
              <span className="slotno">{i + 1}</span>
              <input
                type="color"
                aria-label={`Color of filament ${i + 1}`}
                value={
                  /^#[0-9a-f]{6}$/i.test(f.hex)
                    ? f.hex.toLowerCase()
                    : '#808080'
                }
                onChange={(e) => setFil(i, { hex: e.target.value })}
              />
              <input
                aria-label={`Name of filament ${i + 1}`}
                value={f.name}
                onChange={(e) => setFil(i, { name: e.target.value })}
              />
              <input
                type="number"
                step="0.05"
                min="0.05"
                className="td"
                aria-label={`TD of filament ${i + 1}`}
                placeholder={String(DEFAULT_TD)}
                title="Transmission distance in mm (optional)"
                value={f.td ?? ''}
                onChange={(e) =>
                  setFil(i, {
                    td: e.target.value === '' ? undefined : +e.target.value,
                  })
                }
              />
              {isDebug() && (
                <>
                  <label
                    className="dark"
                    title="Dark / opaque: black-in-colored-mixes rule and black patch apply"
                  >
                    <input
                      type="checkbox"
                      aria-label={`Dark or opaque filament ${i + 1}`}
                      checked={roles[i]?.dark ?? false}
                      onChange={(e) =>
                        setFil(i, { opaqueDark: e.target.checked })
                      }
                    />
                    dark
                  </label>
                  <span className="role">
                    {roles[i]?.white ? 'white' : roles[i]?.dark ? 'dark' : ''}
                  </span>
                </>
              )}
              <button
                className="ghost small"
                aria-label={`Remove filament ${i + 1}`}
                disabled={draft.filaments.length <= 1}
                onClick={() =>
                  update({
                    ...draft,
                    filaments: draft.filaments.filter((_, k) => k !== i),
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <div className="actions wrap">
            <button
              className="ghost small"
              onClick={() =>
                update({
                  ...draft,
                  filaments: [
                    ...draft.filaments,
                    {
                      slot: draft.filaments.length + 1,
                      name: `Filament ${draft.filaments.length + 1}`,
                      hex: '#808080',
                    },
                  ],
                })
              }
            >
              Add filament
            </button>
            <button
              className="ghost small"
              onClick={() => void Sets.deleteSet(set.id)}
            >
              Delete set
            </button>
          </div>
        </div>
      )}

      {problems.map((p) => (
        <div className="error" key={p} role="alert">
          {p}
        </div>
      ))}

      <CalibrationStatus filaments={Sets.calibrationStatus(set)} />
      <p className="note" data-testid="table-status">
        {set.builtin
          ? calibrated
            ? 'Color table: your calibration.'
            : 'Color table: fitted built-in table.'
          : quick
            ? `Color table: instant estimate (linear mix of the hex colors, ${plan.count} recipes). Uncalibrated: rebuild it for light-transport predictions.`
            : calibrated?.meta.partial
              ? `Color table: ${plan.count} recipes from your calibrated filaments plus default optics for the rest. Open Calibrate and print the new filaments only.`
              : calibrated?.meta.uncalibrated
                ? `Color table: ${plan.count} recipes baked from default optics (hex + TD). Uncalibrated: predictions are estimates until you calibrate.`
                : 'Color table: from your calibration.'}
      </p>
      {!set.builtin && (
        <>
          {progress ? (
            <>
              <progress value={progress.frac} max={1} />
              <p className="note">
                {progress.stage} {Math.round(progress.frac * 100)}%
              </p>
              <button
                className="ghost small"
                onClick={() => abort.current?.abort()}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                className="ghost"
                disabled={problems.length > 0}
                onClick={() => void rebuild()}
              >
                Rebuild color table
              </button>
              <p className="note">
                {plan.count} recipes (pairs and triples
                {plan.coarsened ? ', coarser grid to stay under the cap' : ''}
                ); about{' '}
                {fmtSeconds(
                  estimateBakeSeconds(plan.count, photons, workers),
                )}{' '}
                on this device. Optics are guessed from hex color and TD
                (default {DEFAULT_TD} mm): treat predictions as uncalibrated.
              </p>
            </>
          )}
        </>
      )}
      <div className="actions wrap">
        <button className="ghost small" onClick={() => void exportJson()}>
          Save setup…
        </button>
        <button
          className="ghost small"
          onClick={() => importIn.current?.click()}
        >
          Load setup…
        </button>
        <input
          ref={importIn}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Import setup file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const r = Sets.importSetup(await f.text());
              setMsg(`Imported ${r.printers} printers and ${r.sets} sets.`);
            } catch (er) {
              setMsg(`Could not import: ${(er as Error).message}`);
            }
          }}
        />
      </div>
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
    </Section>
  );
}
