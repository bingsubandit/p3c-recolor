import { useState } from 'react';
import { Icon } from './Icon';
import { CalCount, FilamentDots } from './FilamentStatus';
import type { FilamentCal } from '../lib/filamentStatus';
import type { MixFilament } from './PalettePanel';
import { routeNote, type Trust } from '../lib/trust';
import { BLACK_MIX_MESSAGE, type SetNote } from '../lib/setNotes';

/**
 * The one status chip: how far the preview can be trusted (icon and short label) with the filaments as dots.
 * The popover has the details, the "N of M filaments calibrated" count and the way to calibrate the rest.
 */
export function TrustChip({
  trust,
  notes = [],
  blackMix = false,
  cal,
  filaments = [],
  onCalibrate,
}: {
  /** per-filament calibration state of the set */
  cal?: FilamentCal[];
  filaments?: MixFilament[];
  onCalibrate?: () => void;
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
        <span className="trustlabel">{trust.label}</span>
        {cal && cal.length > 0 && (
          <FilamentDots cal={cal} filaments={filaments} />
        )}
      </button>
      {open && (
        <div className="pop" role="dialog" aria-label="About the preview">
          <p>{trust.detail}</p>
          <p className="note" data-testid="trust-routes">
            {routeNote(trust.kind, trust.detail).join(' ')}
          </p>
          {cal && cal.length > 0 && onCalibrate && (
            <CalCount
              cal={cal}
              filaments={filaments}
              dots={false}
              onCalibrate={() => {
                setOpen(false);
                onCalibrate();
              }}
            />
          )}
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
