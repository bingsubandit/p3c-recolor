import { FilePicker } from '../ui';
import { useRef, useState, type ReactNode } from 'react';
import { saveFile } from '../lib/download';
import { parseCalibration } from '../lib/calibration/store';
import * as Sets from '../lib/sets';
import {
  USER_STATE_FILE,
  applyImport,
  exportUserStateText,
  unreadRecords,
  planImport,
  readUserStateFile,
  type ImportPlan,
} from '../lib/userState/file';
import { conflictRows, type ConflictRow } from '../lib/userState/conflicts';
import { markSaved } from '../lib/userState/fileStatus';
import { LoadChoice } from './LoadChoice';

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const notRead = (name: string): string => `${name} could not be read`;
const setupLoaded = (r: { printers: number; sets: number }) =>
  `Loaded ${plural(r.printers, 'printer', 'printers')} and ${plural(r.sets, 'filament set', 'filament sets')}.`;

type Pending =
  | { kind: 'state'; name: string; plan: ImportPlan; rows: ConflictRow[] }
  | { kind: 'setup'; name: string; text: string; rows: ConflictRow[] };

/**
 * Save and load "my setup": the one file that holds the printers, filament sets, calibrations and corrections of this
 * browser (lib/userState/file.ts). Loading a file that would change something already here asks first. Older setup and
 * calibration files are read too. `onMessage` receives what happened, in plain words.
 */
export function useMySetup(
  onMessage: (
    text: string,
    o?: {
      error?: boolean;
      detail?: string;
      sticky?: boolean;
      warn?: boolean;
    },
  ) => void,
): {
  /** whether the browser took the file */
  save: () => Promise<boolean>;
  choose: () => void;
  input: ReactNode;
  prompt: ReactNode;
} {
  const fileIn = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const save = async () => {
    try {
      const text = await exportUserStateText();
      const r = await saveFile(USER_STATE_FILE, text, 'application/json');
      const written = readUserStateFile(text);
      markSaved(written);
      const unread = await unreadRecords();
      const saved =
        r.note ??
        (written.pictures ? 'Setup saved, with card pictures' : 'Setup saved');
      const said = unread
        ? `${saved}. ${unread} unreadable ${unread === 1 ? 'record' : 'records'} left out`
        : saved;
      onMessage(said, { sticky: !!r.note || !!unread });
      return true;
    } catch (e) {
      const er = e as { code?: string; message?: string };
      if (er.code !== 'declined')
        onMessage('Setup not saved', {
          error: true,
          detail: er.message,
        });
      return false;
    }
  };

  const load = async (f: File) => {
    try {
      const text = await f.text();
      let kind: unknown;
      try {
        kind = (JSON.parse(text) as { kind?: unknown } | null)?.kind;
      } catch {
        throw new Error('The file is not valid JSON.');
      }
      if (kind === 'calibration') {
        const r = await Sets.importCalibration(parseCalibration(text));
        const n = Sets.activeSet().filaments.length;
        onMessage(
          r.recorded
            ? `Calibration loaded: ${r.recorded} of ${n} filaments.`
            : r.tableApplied
              ? 'Colours loaded. No calibration was stored from this file.'
              : 'Nothing loaded: this file has no calibration for these filaments.',
          { warn: !r.recorded },
        );
      } else if (kind === 'setup') {
        const conflicts = Sets.setupImportConflicts(text);
        if (conflicts.length)
          setPending({
            kind: 'setup',
            name: f.name,
            text,
            rows: conflicts.map((name) => ({
              id: name,
              title: name,
              mine: { name },
              file: { name },
            })),
          });
        else {
          const r = Sets.importSetup(text);
          onMessage(setupLoaded(r));
        }
      } else {
        const plan = await planImport(readUserStateFile(text));
        if (plan.conflicts.length)
          setPending({
            kind: 'state',
            name: f.name,
            plan,
            rows: await conflictRows(plan),
          });
        else onMessage(await applyImport(plan, false));
      }
    } catch (e) {
      onMessage(notRead(f.name), { error: true, detail: (e as Error).message });
    }
  };

  const finish = async (replace: boolean) => {
    const p = pending;
    setPending(null);
    if (!p) return;
    try {
      if (p.kind === 'state') onMessage(await applyImport(p.plan, replace));
      else {
        const r = Sets.importSetup(p.text, { keepExisting: !replace });
        onMessage(setupLoaded(r));
      }
    } catch (e) {
      onMessage(notRead(p.name), { error: true, detail: (e as Error).message });
    }
  };

  return {
    save,
    choose: () => fileIn.current?.click(),
    input: (
      <FilePicker
        ref={fileIn}
        accept=".json,application/json"
        aria-label="Load my setup file"
        data-testid="mysetup-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void load(f);
        }}
      />
    ),
    prompt: pending && (
      <LoadChoice
        rows={pending.rows}
        onKeep={() => void finish(false)}
        onUseFile={() => void finish(true)}
        onCancel={() => setPending(null)}
      />
    ),
  };
}
