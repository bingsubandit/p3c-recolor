import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as Cal from '../lib/calibration/store';
import { saveFile } from '../lib/download';
import type { FilamentCal } from '../lib/filamentStatus';
import * as Sets from '../lib/sets';
import { BLACK_MIX_MESSAGE, type SetNote } from '../lib/setNotes';
import type { SetupAction, SetupStatus } from '../lib/setupStatus';
import { latestFit, routeNote, type Trust } from '../lib/trust';
import { shortDate } from '../lib/userState/fileStatus';
import { ColourTable } from './ColourTable';
import { FileRow } from './FileRow';
import { ForgetDialog } from './ForgetDialog';
import { PrinterCard } from './PrinterCard';
import {
  SetForm,
  SetList,
  setMenuItems,
  setName,
  type SetEdit,
} from './SetList';
import { SpoolTiles } from './SpoolTiles';
import {
  Button,
  Icon,
  IconButton,
  Menu,
  Panel,
  StatusSymbol,
  type MenuEntry,
} from '../ui';

/**
 * Setup: what is loaded and how far it can be trusted, its spools, the printer, the other sets and the setup file.
 * A panel under the top bar (full screen on a phone); Escape or the close button dismisses it.
 */
export function SetupPanel({
  cal,
  status,
  trust,
  notes = [],
  blackMix = false,
  onClose,
  onCalibrate,
  onAction,
  onSave,
  onLoad,
  onClear,
  onRestore,
  onMessage,
}: {
  cal: FilamentCal[];
  status: SetupStatus;
  trust: Trust;
  notes?: SetNote[];
  /** a recipe in the palette mixes black with a colour */
  blackMix?: boolean;
  onClose: () => void;
  onCalibrate: () => void;
  /** the state's action other than calibrating */
  onAction: (kind: Exclude<SetupAction['kind'], 'calibrate'>) => void;
  onSave: () => void;
  onLoad: () => void;
  onClear: () => void;
  onRestore: () => void;
  onMessage: (text: string, o?: { error?: boolean; detail?: string }) => void;
}) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  useSyncExternalStore(Cal.subscribe, Cal.getVersion);
  const set = Sets.activeSet();
  const printer = Sets.activePrinter();
  const ref = useRef<HTMLDivElement>(null);
  const [about, setAbout] = useState(false);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [table, setTable] = useState(false);
  const [edit, setEdit] = useState<SetEdit | null>(null);
  const [forget, setForget] = useState(false);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // a dialog above the panel takes Escape for itself
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('.overlay')
      )
        onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  const fail = (text: string) => onMessage(text, { error: true });
  const elsewhere = cal.filter((c) => c.state === 'elsewhere');
  const action = status.action;
  // stopping an update is offered once, by the progress message
  const other =
    action && action.kind !== 'calibrate' && action.kind !== 'stop'
      ? action
      : null;
  const statuses = Sets.shownStatus(set);
  const fitted = latestFit(statuses);
  const when =
    status.kind === 'calibrated' && fitted ? ` ${shortDate(fitted)}` : '';
  const current = Cal.currentCalibration();
  const exportCalibration = async () => {
    if (!current) return;
    try {
      const r = await saveFile(
        'p3c_calibration.json',
        JSON.stringify(Cal.toFile(current)),
        'application/json',
      );
      onMessage(r.note ?? `Saved ${r.filename}`);
    } catch (e) {
      if ((e as { code?: string }).code !== 'declined')
        fail('Could not save the file');
    }
  };
  const menu: MenuEntry[] = [
    ...setMenuItems(set, setEdit, fail),
    { kind: 'sep', id: 's1' },
    {
      id: 'cal-save',
      label: 'Save this calibration only',
      disabled: !current,
      onSelect: () => void exportCalibration(),
    },
    {
      id: 'forget',
      label: 'Forget calibration…',
      disabled: !statuses.some((s) => s.calibrated),
      onSelect: () => setForget(true),
    },
    {
      id: 'table',
      label: table ? 'Hide colour table' : 'Colour table',
      onSelect: () => setTable(!table),
    },
  ];

  return (
    <>
      <Panel
        ref={ref}
        floating
        className="setuppanel"
        aria-label="Setup"
        tabIndex={-1}
        footer={
          <FileRow
            onSave={onSave}
            onLoad={onLoad}
            onClear={onClear}
            onRestore={onRestore}
          />
        }
      >
        <div className="ppbody">
          <header>
            <div className="title">
              <h2 data-testid="set-name">{setName(set)}</h2>
              <Button
                variant="quiet"
                size="sm"
                className={`statebtn state ${status.tone}`}
                data-testid="setup-status"
                aria-expanded={about}
                onClick={() => setAbout(!about)}
              >
                <StatusSymbol kind={status.symbol} size={18} />
                {status.words}
                {when}
                <span className="vh">, what this means</span>
                <Icon name="chevron-down" className="flip" />
              </Button>
            </div>
            <div className="headactions">
              {other && (
                <Button
                  variant="main"
                  onClick={() => onAction(other.kind as 'retry')}
                >
                  {other.label}
                </Button>
              )}
              <Button
                variant={
                  other ||
                  status.kind === 'calibrated' ||
                  status.kind === 'updating'
                    ? 'plain'
                    : 'main'
                }
                data-testid="setup-calibrate"
                onClick={onCalibrate}
              >
                {action?.kind === 'calibrate' ? action.label : 'Calibrate'}
              </Button>
              <Menu label="Manage set" items={menu}>
                Manage
                <Icon name="chevron-down" className="flip" />
              </Menu>
              <IconButton icon="x" label="Close setup" onClick={onClose} />
            </div>
          </header>
          {edit?.id === set.id && (
            <SetForm
              set={set}
              kind={edit.kind}
              onDone={() => setEdit(null)}
              onError={fail}
            />
          )}
          {about && (
            <div className="about">
              <p data-testid="trust-detail">
                <b>{trust.label}.</b> {trust.detail}
              </p>
              {status.kind === 'apart' && (
                <p>
                  Every spool is measured, but not together with the others.
                </p>
              )}
              <p data-testid="trust-routes">
                {routeNote(trust.kind, trust.detail).join(' ')}
              </p>
              {elsewhere.length > 0 && (
                <p>
                  {elsewhere.map((c) => c.name).join(', ')}{' '}
                  {elsewhere.length > 1 ? 'were' : 'was'} calibrated on another
                  printer.
                </p>
              )}
              {blackMix && (
                <p data-testid="trust-note-black-mix">{BLACK_MIX_MESSAGE}</p>
              )}
            </div>
          )}
          <SpoolTiles rings={status.spools.map((s) => s.ring)} />
          {notes
            .filter((n) => n.id !== 'printer')
            .map((n) => (
              <p
                key={n.id}
                className="note ppnote"
                data-testid={`trust-note-${n.id}`}
              >
                <StatusSymbol kind="warn" tone={n.bad ? 'bad' : 'warn'} />
                <span>{n.text}</span>
              </p>
            ))}
          <div className="printerrow">
            <Button
              variant="quiet"
              row
              icon="printer"
              aria-expanded={printerOpen}
              aria-label={`Printer: ${printer.name}`}
              onClick={() => setPrinterOpen(!printerOpen)}
            >
              <span className="name">
                {printer.name.replace(/^Bambu Lab /, '')}
              </span>
              <Icon name="chevron-down" className="flip" />
            </Button>
            {printerOpen && <PrinterCard />}
          </div>
          <SetList onError={fail} />
          {table && (
            <section className="colourtable" aria-label="Colour table">
              <ColourTable />
            </section>
          )}
        </div>
      </Panel>
      {forget && (
        <ForgetDialog
          onClose={() => setForget(false)}
          onSave={onSave}
          onError={fail}
          onForgot={() => onMessage('Calibration forgotten')}
        />
      )}
    </>
  );
}
