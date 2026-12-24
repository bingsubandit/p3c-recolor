import { useState, useSyncExternalStore } from 'react';
import { calibrationSummary } from '../lib/filamentStatus';
import { PRESETS, type FilamentSet } from '../lib/filaments';
import * as Sets from '../lib/sets';
import { Icon } from './Icon';
import { Menu, type MenuEntry } from './Menu';
import { Spool } from './Spool';
import { StatusSymbol } from './StatusSymbol';

export const setName = (s: FilamentSet): string =>
  s.builtin ? 'Starter set' : s.name;

/** A set being renamed or about to be deleted. */
export interface SetEdit {
  id: string;
  kind: 'rename' | 'delete';
}

/** Run one change of the sets as an undo step, reporting a failure. */
export const setStep = (
  label: string,
  fn: () => Promise<unknown>,
  onError: (text: string) => void,
): void => {
  Sets.setupStep(label, fn).catch((e: Error) => onError(e.message));
};

export function setMenuItems(
  s: FilamentSet,
  edit: (e: SetEdit) => void,
  onError: (text: string) => void,
): MenuEntry[] {
  return [
    ...(s.builtin
      ? []
      : [
          {
            id: 'rename',
            label: 'Rename',
            onSelect: () => edit({ id: s.id, kind: 'rename' }),
          },
        ]),
    {
      id: 'duplicate',
      label: 'Duplicate',
      onSelect: () =>
        setStep(
          'Copy filament set',
          () => Sets.copySet(s, `${setName(s)} copy`),
          onError,
        ),
    },
    ...(s.builtin
      ? []
      : [
          {
            id: 'delete',
            label: 'Delete set',
            onSelect: () => edit({ id: s.id, kind: 'delete' }),
          },
        ]),
  ];
}

export function SetForm({
  set,
  kind,
  onDone,
  onError,
}: {
  set: FilamentSet;
  kind: SetEdit['kind'];
  onDone: () => void;
  onError: (text: string) => void;
}) {
  const [name, setNameText] = useState(set.name);
  if (kind === 'delete')
    return (
      <div className="setform" role="alert">
        <span>Delete {set.name}? Its spools stay calibrated.</span>
        <button
          type="button"
          className="ui-btn danger"
          autoFocus
          onClick={() => {
            onDone();
            setStep(
              'Delete filament set',
              () => Sets.deleteSet(set.id),
              onError,
            );
          }}
        >
          Delete
        </button>
        <button type="button" className="ui-btn" onClick={onDone}>
          Keep it
        </button>
      </div>
    );
  return (
    <form
      className="setform"
      onSubmit={(e) => {
        e.preventDefault();
        onDone();
        setStep(
          'Rename filament set',
          () => Sets.renameSet(set.id, name),
          onError,
        );
      }}
    >
      <input
        aria-label={`New name of ${set.name}`}
        value={name}
        autoFocus
        onChange={(e) => setNameText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          onDone();
        }}
      />
      <button type="submit" className="ui-btn primary" disabled={!name.trim()}>
        Save name
      </button>
      <button type="button" className="ui-btn" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}

/** The sets that are not loaded, one tap to switch, and starting a new one. */
export function SetList({ onError }: { onError: (text: string) => void }) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const active = Sets.activeSet();
  const others = Sets.allSets().filter((s) => s.id !== active.id);
  const [edit, setEdit] = useState<SetEdit | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <section className="sets" aria-label="Filament sets">
      {others.length > 0 && <h3>Other sets</h3>}
      <ul>
        {others.map((s) => {
          const status = Sets.shownStatus(s);
          const done = status.filter((x) => x.calibrated).length;
          const summary = calibrationSummary(status);
          return (
            <li key={s.id}>
              {edit?.id === s.id ? (
                <SetForm
                  set={s}
                  kind={edit.kind}
                  onDone={() => setEdit(null)}
                  onError={onError}
                />
              ) : (
                <div className="setrow">
                  <button
                    type="button"
                    className="use"
                    onClick={() =>
                      setStep(
                        'Change filament set',
                        () => Sets.selectSet(s.id),
                        onError,
                      )
                    }
                  >
                    <span className="spools">
                      {s.filaments.map((f, i) => (
                        <Spool
                          key={i}
                          hex={f.hex}
                          ring={status[i]?.calibrated ? 'solid' : 'dashed'}
                          size={22}
                        />
                      ))}
                    </span>
                    <b>{setName(s)}</b>
                    <span
                      className="setstatus"
                      data-testid={`set-status-${s.id}`}
                      data-tip={summary}
                    >
                      <StatusSymbol
                        kind={
                          done === 0
                            ? 'estimate'
                            : done < status.length
                              ? 'partial'
                              : 'done'
                        }
                        tone={done === status.length ? 'ok' : 'warn'}
                        size={18}
                      />
                      <span className="vh">{summary}</span>
                    </span>
                  </button>
                  <Menu
                    label={`Edit ${setName(s)}`}
                    items={setMenuItems(s, setEdit, onError)}
                  >
                    Edit
                    <Icon name="chevron-down" className="turn" />
                  </Menu>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="ui-btn ghost newset"
        aria-expanded={adding}
        onClick={() => setAdding(!adding)}
      >
        <Icon name="plus" size={20} />
        New set
        <Icon name="chevron-down" className="turn" />
      </button>
      {adding && (
        <ul className="starts" aria-label="Start from">
          {PRESETS.filter((p) => !p.builtin).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="ui-btn ghost"
                onClick={() => {
                  setAdding(false);
                  setStep(
                    'Copy filament set',
                    () => Sets.copySet(p, p.name),
                    onError,
                  );
                }}
              >
                <span className="spools">
                  {p.filaments.map((f, i) => (
                    <Spool key={i} hex={f.hex} ring="dashed" size={22} />
                  ))}
                </span>
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
