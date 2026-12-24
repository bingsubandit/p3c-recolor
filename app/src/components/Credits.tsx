import { useEffect, useRef } from 'react';
import {
  OPENPRINTTAG_LICENCE,
  OPENPRINTTAG_LINE,
  OPENPRINTTAG_URL,
  LUCIDE_LICENCE,
  LUCIDE_LINE,
  FIGTREE_LINE,
  FILAMENTCOLORS_CHANGES,
  FILAMENTCOLORS_LICENCE_URL,
  FILAMENTCOLORS_LINE,
  FILAMENTCOLORS_URL,
} from '../lib/credits';
import { OPENPRINTTAG_META } from '../lib/filaments/openprinttag';
import { BUILD_ID } from '../lib/buildId';
import { PREDICTION_CONFIG_SHA } from '../lib/predictionConfigId';
import figtreeLicence from '../assets/fonts/OFL.txt?raw';
import { Icon } from './Icon';

/** Credits and version: the licences of the data, icons and font, and the build of this page. */
export function Credits({
  onClose,
  note,
}: {
  onClose: () => void;
  /** extra version line (?debug) */
  note?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus();
  }, []);
  return (
    <div className="overlay" onClick={onClose}>
      <div
        ref={ref}
        className="dialog credits"
        role="dialog"
        aria-modal="true"
        aria-label="Credits and version"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      >
        <div className="dhead">
          <h3>Credits and version</h3>
          <button
            type="button"
            className="ui-btn ui-ibtn ghost"
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="x" size={20} />
          </button>
        </div>
        <p
          data-testid="build-id"
          data-prediction-config={PREDICTION_CONFIG_SHA}
        >
          Build {BUILD_ID}
        </p>
        {note && <p>{note}</p>}
        <p data-testid="credits-line">{OPENPRINTTAG_LINE}.</p>
        <p>
          <a href={OPENPRINTTAG_URL} target="_blank" rel="noreferrer">
            {OPENPRINTTAG_URL}
          </a>{' '}
          (version {OPENPRINTTAG_META.commit.slice(0, 7)}). Colours and
          transparency values are the makers’ published figures, not checked by
          us.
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
          <a href={FILAMENTCOLORS_LICENCE_URL} target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          . {FILAMENTCOLORS_CHANGES} They are community figures from the site's
          0 to 100 scale, not checked by us.
        </p>
        <p data-testid="credits-icons-line">{LUCIDE_LINE}.</p>
        <details>
          <summary>Icon licences</summary>
          <pre data-testid="credits-icons-licence">{LUCIDE_LICENCE}</pre>
        </details>
        <p data-testid="credits-font-line">{FIGTREE_LINE}.</p>
        <details>
          <summary>Font licence</summary>
          <pre data-testid="credits-font-licence">{figtreeLicence}</pre>
        </details>
      </div>
    </div>
  );
}
