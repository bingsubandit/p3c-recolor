import { useEffect, useRef } from 'react';
import type { Checklist } from '../lib/exportChecklist';

/** Dialog opened by Export: what the print needs, then the download. */
export function ExportChecklist({
  list,
  fileName,
  busy,
  onExport,
  onClose,
}: {
  list: Checklist;
  fileName: string;
  busy?: boolean;
  onExport: () => void;
  onClose: () => void;
}) {
  const stop = list.warnings.some((w) => w.level === 'stop');
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div
      className="overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="dialog checklist"
        role="dialog"
        aria-modal="true"
        aria-label="Before you export"
      >
        <div className="dhead">
          <h3>Before you export</h3>
          <button className="ghost small" onClick={onClose}>
            Cancel
          </button>
        </div>
        {list.warnings.length > 0 && (
          <ul className="cl-warn" aria-label="Warnings">
            {list.warnings.map((w) => (
              <li key={w.id} className={w.level} data-testid={`cl-${w.id}`}>
                {w.text}
              </li>
            ))}
          </ul>
        )}
        <h4>1. Load these filaments</h4>
        <ol className="cl-slots" aria-label="Filaments to load">
          {list.slots.map((s) => (
            <li key={s.slot} className={s.usedBy ? '' : 'unused'}>
              <span className="slotno">{s.slot}</span>
              <span className="chip" style={{ background: s.hex }} />
              <span className="cl-name">
                <b>{s.name}</b>
                {s.brand && <small>{s.brand}</small>}
                {s.hint && <small className="hint">{s.hint}</small>}
              </span>
              <span className="cl-use">
                {s.usedBy
                  ? `used by ${s.usedBy} color${s.usedBy === 1 ? '' : 's'}`
                  : 'not used by this model'}
              </span>
            </li>
          ))}
        </ol>
        <h4>2. Print settings in the file</h4>
        <dl className="cl-settings" aria-label="Print settings">
          {list.settings.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
        <p className="note">
          Keep these settings: the colors were worked out for them. Changing the
          layer height or the walls changes how the colors look.
        </p>
        <h4>3. Check in Bambu Studio</h4>
        <ol className="cl-steps" aria-label="Checks in Bambu Studio">
          {list.studioSteps.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
        <div className="actions">
          <button
            ref={ref}
            className="primary"
            disabled={stop || busy}
            onClick={onExport}
          >
            Download {fileName}
          </button>
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
