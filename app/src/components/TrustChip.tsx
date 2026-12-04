import { useState } from 'react';
import type { Trust } from '../lib/trust';
import type { SetNote } from '../lib/setNotes';

/** Top-bar chip saying how far the preview can be trusted; the popover explains it in words. */
export function TrustChip({
  trust,
  notes = [],
}: {
  trust: Trust;
  notes?: SetNote[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`trust ${trust.kind}`} data-testid="trust-chip">
      <button
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
      >
        {trust.label}
      </button>
      {open && (
        <div className="pop" role="dialog" aria-label="About the preview">
          <p>{trust.detail}</p>
          {/* the 'printer' note repeats what the chip text above already says */}
          {notes
            .filter((n) => n.id !== 'printer')
            .map((n) => (
              <p key={n.id} className="note" data-testid={`trust-note-${n.id}`}>
                {n.text}
              </p>
            ))}
          <button className="ghost small" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
