import { useState } from 'react';
import { Icon } from './Icon';
import type { Trust } from '../lib/trust';
import { BLACK_MIX_MESSAGE, type SetNote } from '../lib/setNotes';

/** Top-bar chip saying how far the preview can be trusted; the popover explains it in words. */
export function TrustChip({
  trust,
  notes = [],
  blackMix = false,
}: {
  trust: Trust;
  notes?: SetNote[];
  /** a recipe in the palette mixes black with a colour */
  blackMix?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`trust ${trust.kind}`} data-testid="trust-chip">
      <button
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
      >
        <Icon
          name={trust.kind === 'calibrated' ? 'shield-check' : 'triangle-alert'}
          size={14}
        />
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
          {blackMix && (
            <p className="note" data-testid="trust-note-black-mix">
              {BLACK_MIX_MESSAGE}
            </p>
          )}
          <button className="ghost small" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
