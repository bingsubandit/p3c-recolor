import { useState } from 'react';
import { calibrationSummary } from '../lib/filamentStatus';
import * as Sets from '../lib/sets';

/**
 * The saved filament sets with their calibration status (the same per-filament status the slots and the trust
 * chip show): use, rename, delete. Deleting a set never removes the calibrations of its filaments.
 */
export function SavedSets({
  activeId,
  onUse,
  onRename,
  onDelete,
}: {
  activeId: string;
  onUse: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<string | null>(null);
  return (
    <ul>
      {Sets.allSets().map((s) => {
        const label = s.builtin
          ? 'CMYKW starter set (Snapmaker, Overture, Bambu)'
          : s.name;
        const editing = renaming?.id === s.id;
        return (
          <li key={s.id} className="savedset">
            {editing ? (
              <form
                className="renameset"
                onSubmit={(e) => {
                  e.preventDefault();
                  onRename(s.id, renaming.name);
                  setRenaming(null);
                }}
              >
                <input
                  aria-label={`New name of ${s.name}`}
                  value={renaming.name}
                  autoFocus
                  onChange={(e) =>
                    setRenaming({ id: s.id, name: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setRenaming(null);
                    }
                  }}
                />
                <button
                  type="submit"
                  className="ghost small"
                  disabled={!renaming.name.trim()}
                >
                  Save name
                </button>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => setRenaming(null)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <>
                <button
                  role="menuitem"
                  className={`ghost small ${s.id === activeId ? 'on' : ''}`}
                  aria-current={s.id === activeId ? 'true' : undefined}
                  onClick={() => onUse(s.id)}
                >
                  {label} ({s.filaments.length})
                </button>
                <span
                  className="setstatus"
                  data-testid={`set-status-${s.id}`}
                >
                  {calibrationSummary(Sets.calibrationStatus(s))}
                </span>
                {!s.builtin && (
                  <>
                    <button
                      className="ghost small"
                      aria-label={`Rename set ${s.name}`}
                      onClick={() => setRenaming({ id: s.id, name: s.name })}
                    >
                      Rename
                    </button>
                    <button
                      className="ghost small"
                      aria-label={`Delete set ${s.name}`}
                      aria-expanded={deleting === s.id}
                      onClick={() => setDeleting(s.id)}
                    >
                      ×
                    </button>
                  </>
                )}
              </>
            )}
            {deleting === s.id && !s.builtin && (
              <div className="confirmset" role="alert">
                <span>
                  Delete the set {s.name}? Its filaments keep their
                  calibrations.
                </span>
                <button
                  className="ghost small"
                  onClick={() => {
                    setDeleting(null);
                    onDelete(s.id);
                  }}
                >
                  Yes, delete
                </button>
                <button
                  className="ghost small"
                  onClick={() => setDeleting(null)}
                >
                  Keep it
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
