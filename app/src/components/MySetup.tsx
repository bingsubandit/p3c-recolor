import { useRef, useState, type ReactNode } from 'react';
import { saveFile } from '../lib/download';
import { parseCalibration } from '../lib/calibration/store';
import * as Sets from '../lib/sets';
import {
  USER_STATE_FILE,
  applyImport,
  describeConflicts,
  exportUserStateText,
  planImport,
  readUserStateFile,
  type ImportPlan,
} from '../lib/userState/file';

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const notRead = (name: string): string => `${name} could not be read`;
const setupLoaded = (r: { printers: number; sets: number }) =>
  `Loaded ${plural(r.printers, 'printer', 'printers')} and ${plural(r.sets, 'filament set', 'filament sets')}.`;

type Pending =
  | { kind: 'state'; name: string; plan: ImportPlan }
  | { kind: 'setup'; name: string; text: string; conflicts: string[] };

/**
 * Save and load "my setup": the one file that holds the printers, filament sets, calibrations and corrections of this
 * browser (lib/userState/file.ts). Loading a file that would change something already here asks first. Older setup and
 * calibration files are read too. `onMessage` receives what happened, in plain words.
 */
export function useMySetup(
  onMessage: (
    text: string,
    o?: { error?: boolean; detail?: string; sticky?: boolean },
  ) => void,
): {
  save: () => Promise<void>;
  choose: () => void;
  input: ReactNode;
  prompt: ReactNode;
} {
  const fileIn = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const save = async () => {
    try {
      const r = await saveFile(
        USER_STATE_FILE,
        await exportUserStateText(),
        'application/json',
      );
      onMessage(r.note ?? 'Setup saved', { sticky: !!r.note });
    } catch (e) {
      const er = e as { code?: string; message?: string };
      if (er.code !== 'declined')
        onMessage('Could not save your setup', {
          error: true,
          detail: er.message,
        });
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
        onMessage(
          `Calibration loaded: ${r.matched} of ${Sets.activeSet().filaments.length} filaments of this set are in the file.`,
        );
      } else if (kind === 'setup') {
        const conflicts = Sets.setupImportConflicts(text);
        if (conflicts.length)
          setPending({ kind: 'setup', name: f.name, text, conflicts });
        else {
          const r = Sets.importSetup(text);
          onMessage(setupLoaded(r));
        }
      } else {
        const plan = await planImport(readUserStateFile(text));
        if (plan.conflicts.length)
          setPending({ kind: 'state', name: f.name, plan });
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

  const names =
    pending?.kind === 'state'
      ? describeConflicts(pending.plan.conflicts)
      : pending?.conflicts.join(', ');
  return {
    save,
    choose: () => fileIn.current?.click(),
    input: (
      <input
        ref={fileIn}
        type="file"
        accept=".json,application/json"
        hidden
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
      <div
        className="message prompt"
        role="alertdialog"
        aria-label="Load my setup"
        data-testid="mysetup-prompt"
      >
        <p>
          The file has different versions of things already on this device:{' '}
          {names}. Keep the ones on this device, or use the file&apos;s?
        </p>
        <div className="actions wrap">
          <button className="ui-btn" onClick={() => void finish(false)}>
            Keep mine
          </button>
          <button className="ui-btn" onClick={() => void finish(true)}>
            Use the file&apos;s
          </button>
          <button className="ui-btn" onClick={() => setPending(null)}>
            Cancel
          </button>
        </div>
      </div>
    ),
  };
}
