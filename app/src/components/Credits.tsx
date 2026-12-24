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
import { Dialog } from '../ui/Dialog';
import { Fold } from '../ui/Disclosure';

/** Credits and version: the licences of the data, icons and font, and the build of this page. */
export function Credits({
  onClose,
  note,
}: {
  onClose: () => void;
  /** extra version line (?debug) */
  note?: string;
}) {
  return (
    <Dialog title="Credits and version" className="credits" onClose={onClose}>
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
      <Fold summary="Licence text">
        <pre data-testid="credits-licence">{OPENPRINTTAG_LICENCE}</pre>
      </Fold>
      <p data-testid="credits-filamentcolors">
        {FILAMENTCOLORS_LINE}.{' '}
        <a href={FILAMENTCOLORS_URL} target="_blank" rel="noreferrer">
          filamentcolors.xyz
        </a>
        ,{' '}
        <a href={FILAMENTCOLORS_LICENCE_URL} target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>
        . {FILAMENTCOLORS_CHANGES} They are community figures from the site's 0
        to 100 scale, not checked by us.
      </p>
      <p data-testid="credits-icons-line">{LUCIDE_LINE}.</p>
      <Fold summary="Icon licences">
        <pre data-testid="credits-icons-licence">{LUCIDE_LICENCE}</pre>
      </Fold>
      <p data-testid="credits-font-line">{FIGTREE_LINE}.</p>
      <Fold summary="Font licence">
        <pre data-testid="credits-font-licence">{figtreeLicence}</pre>
      </Fold>
    </Dialog>
  );
}
