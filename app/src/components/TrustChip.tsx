import { useState } from 'react';
import type { Trust } from '../lib/trust';

/** Top-bar chip saying how far the preview can be trusted; the popover explains it in words. */
export function TrustChip({ trust }: { trust: Trust }) {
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
          <button className="ghost small" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
