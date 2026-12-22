import { useState } from 'react';
import {
  OPENPRINTTAG_LICENCE,
  OPENPRINTTAG_LINE,
  OPENPRINTTAG_URL,
  LUCIDE_LICENCE,
  LUCIDE_LINE,
  FILAMENTCOLORS_CHANGES,
  FILAMENTCOLORS_LICENCE_URL,
  FILAMENTCOLORS_LINE,
  FILAMENTCOLORS_URL,
} from '../lib/credits';
import { OPENPRINTTAG_META } from '../lib/filaments/openprinttag';

/** Small credits / about popover: the filament data licence text lives here. */
export function Credits({
  open: openProp,
  onOpenChange,
}: {
  /** controlled state (the Help menu opens it too); uncontrolled when absent */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const [own, setOwn] = useState(false);
  const open = openProp ?? own;
  const setOpen = (v: boolean) => {
    setOwn(v);
    onOpenChange?.(v);
  };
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
          <p data-testid="credits-filamentcolors">
            {FILAMENTCOLORS_LINE}.{' '}
            <a href={FILAMENTCOLORS_URL} target="_blank" rel="noreferrer">
              filamentcolors.xyz
            </a>
            ,{' '}
            <a
              href={FILAMENTCOLORS_LICENCE_URL}
              target="_blank"
              rel="noreferrer"
            >
              CC BY 4.0
            </a>
            . {FILAMENTCOLORS_CHANGES} They are community figures from the
            site's 0 to 100 scale, not checked by us.
          </p>
          <p data-testid="credits-icons-line">{LUCIDE_LINE}.</p>
          <details>
            <summary>Icon licences</summary>
            <pre data-testid="credits-icons-licence">{LUCIDE_LICENCE}</pre>
          </details>
          <button className="ghost small" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </span>
  );
}
