import { useState, useSyncExternalStore } from 'react';
import { calibrationSummary } from '../lib/filamentStatus';
import { PRESETS, type FilamentSet } from '../lib/filaments';
import * as Sets from '../lib/sets';
import { Button, Icon, TextField } from '../ui';
import { Menu, type MenuEntry } from '../ui/Menu';
import { Spool } from '../ui/Spool';
import { StatusSymbol } from './StatusSymbol';

export const setName = (s: FilamentSet): string =>
  s.builtin ? 'Starter set' : s.name;

/** For sets of the same name: the filaments of this one that not all of them have. */
function apart(s: FilamentSet, all: readonly FilamentSet[]): string {
  const named = (f: FilamentSet['filaments'][number]) =>
    [f.brand, f.name].filter(Boolean).join(' ');
  const twins = all.filter((x) => setName(x) === setName(s));
  return s.filaments
    .map(named)
    .filter((n) => !twins.every((t) => t.filaments.some((f) => named(f) === n)))
    .join(', ');
}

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
    {
      id: 'rename',
      label: 'Rename',
      // the starter set is the app's own: it keeps its name
      disabled: !!s.builtin,
      ...(s.builtin ? { hint: 'Duplicate the starter set to name it' } : {}),
      onSelect: () => edit({ id: s.id, kind: 'rename' }),
    },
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
            danger: true,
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
        <Button
          variant="danger"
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
        </Button>
        <Button onClick={onDone}>Keep it</Button>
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
      <TextField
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
      <Button type="submit" variant="main" disabled={!name.trim()}>
        Save name
      </Button>
      <Button onClick={onDone}>Cancel</Button>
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
                  <Button
                    variant="quiet"
                    row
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
                    <span className="name">
                      {setName(s)}
                      {apart(s, Sets.allSets()) && (
                        <small className="ui-field-hint">
                          {apart(s, Sets.allSets())}
                        </small>
                      )}
                    </span>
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
                  </Button>
                  <Menu
                    align="end"
                    label={`Edit ${setName(s)}`}
                    items={setMenuItems(s, setEdit, onError)}
                  >
                    Edit
                    <Icon name="chevron-down" className="flip" />
                  </Menu>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Button
        variant="quiet"
        row
        icon="plus"
        aria-expanded={adding}
        onClick={() => setAdding(!adding)}
      >
        New set
        <Icon name="chevron-down" className="flip" />
      </Button>
      {adding && (
        <ul className="starts" aria-label="Start from">
          {PRESETS.filter((p) => !p.builtin).map((p) => (
            <li key={p.id}>
              <Button
                variant="quiet"
                row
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
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
