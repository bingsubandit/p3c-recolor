import { useState } from 'react';
import {
  OPENPRINTTAG_LICENCE,
  OPENPRINTTAG_LINE,
  OPENPRINTTAG_URL,
} from '../lib/credits';
import { OPENPRINTTAG_META } from '../lib/filaments/openprinttag';

/** Small credits / about popover: the filament data licence text lives here. */
export function Credits() {
  const [open, setOpen] = useState(false);
  return (
    <span className="credits">
      <button
        className="linkbtn"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Credits
      </button>
      {open && (
        <div className="pop" role="dialog" aria-label="Credits">
          <h3>Credits</h3>
          <p data-testid="credits-line">{OPENPRINTTAG_LINE}.</p>
          <p>
            <a href={OPENPRINTTAG_URL} target="_blank" rel="noreferrer">
              {OPENPRINTTAG_URL}
            </a>{' '}
            (version {OPENPRINTTAG_META.commit.slice(0, 7)}). Colours and
            transparency values are the makers’ published figures, not checked
            by us.
          </p>
          <details>
            <summary>Licence text</summary>
            <pre data-testid="credits-licence">{OPENPRINTTAG_LICENCE}</pre>
          </details>
          <button className="ghost small" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </span>
  );
}
