import { usePhoneLayout } from '../hooks/usePhoneLayout';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as Cal from '../lib/calibration/store';
import type { FilamentCal } from '../lib/filamentStatus';
import * as Sets from '../lib/sets';
import { BLACK_MIX_MESSAGE } from '../lib/setNotes';
import type { AppWarning, WarningAction } from '../lib/warnings';
import type { SetupAction, SetupStatus } from '../lib/setupStatus';
import { latestFit, type Trust } from '../lib/trust';
import { shortDate } from '../lib/userState/fileStatus';
import { FileRow } from './FileRow';
import { PrinterCard } from './PrinterCard';
import { SetForm, SetList, setMenuItems, type SetEdit } from './SetList';
import { SpoolTiles } from './SpoolTiles';
import type { SpoolSay } from './SpoolMenu';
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
  warnings,
  request,
  blackMix = false,
  onClose,
  onCalibrate,
  onAction,
  onSave,
  onLoad,
  onClear,
  onRestore,
  onMessage,
  onTransparentAdded,
}: {
  cal: FilamentCal[];
  status: SetupStatus;
  trust: Trust;
  warnings?: readonly AppWarning[];
  /** a warning's action, for the spools */
  request?: WarningAction | null;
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
  onMessage: SpoolSay;
  onTransparentAdded?: (kind: 'clear' | 'tinted') => void;
}) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  useSyncExternalStore(Cal.subscribe, Cal.getVersion);
  const set = Sets.activeSet();
  const printer = Sets.activePrinter();
  const phone = usePhoneLayout() !== null;
  const ref = useRef<HTMLDivElement>(null);
  const [about, setAbout] = useState(false);
  const [printerOpen, setPrinterOpen] = useState(false);
  const [edit, setEdit] = useState<SetEdit | null>(null);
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
  const menu: MenuEntry[] = setMenuItems(set, setEdit, fail);

  return (
    <>
      <Panel
        ref={ref}
        floating
        className="setuppanel"
        aria-label="Setup"
        // a full page on a phone, with the title bar of one
        {...(phone && {
          title: 'Setup',
          onClose,
          closeLabel: 'Close setup',
        })}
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
              <h2 data-testid="set-name">{set.name}</h2>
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
              <Menu label="Manage set" items={menu} align="end">
                Manage
                <Icon name="chevron-down" className="flip" />
              </Menu>
              {!phone && (
                <IconButton icon="x" label="Close setup" onClick={onClose} />
              )}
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
              {blackMix && (
                <p data-testid="trust-note-black-mix">{BLACK_MIX_MESSAGE}</p>
              )}
            </div>
          )}
          <SpoolTiles
            onTransparentAdded={onTransparentAdded}
            rings={status.spools.map((s) => s.ring)}
            warnings={warnings}
            request={request}
            onSay={onMessage}
            elsewhere={cal.filter((c) => c.state === 'elsewhere')}
          />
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
        </div>
      </Panel>
    </>
  );
}
