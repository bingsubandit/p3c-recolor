import { joinNames } from '../lib/joinNames';
import { uncalibratedIn, type FilamentCal } from '../lib/filamentStatus';
import * as C from '../lib/corrections';
import { recipeKey, type OptimizerParams } from '../lib/optimizer';
import type { Transparency } from '../lib/palette';
import type { Recipe } from '../lib/types';
import { Button, Chip, Icon, IconButton, Meter, SplitSwatch } from '../ui';
import {
  fmtPct,
  rowName,
  type MixFilament,
  type Row,
  SeeMark,
  seeSwatch,
} from './PalettePanel';
import { RowEditor } from './RowEditor';

/**
 * The inspector of one colour: header (swatches, name, share, match, hide and keep-mix buttons), the "Mix kept"
 * banner and the three sections of RowEditor. Opens on a click in the palette or on the model.
 */
export function Inspector({
  row,
  rows,
  params,
  mixFilaments,
  calStates = [],
  hidden = false,
  onClose,
  back = false,
  onLock,
  onToggleHidden,
  onPick,
  onTarget,
  onEditing,
  onPreview,
  updating,
  onResetTarget,
  onCustomMix,
  onTransparency,
  onAddFilament,
  onUnmerge,
}: {
  row: Row;
  rows: Row[];
  params: OptimizerParams;
  mixFilaments?: MixFilament[];
  calStates?: FilamentCal[];
  hidden?: boolean;
  onClose: () => void;
  /** phone: the inspector is a page of the sheet, left by going back */
  back?: boolean;
  onLock: (id: number) => void;
  onToggleHidden?: (id: number) => void;
  onPick: (id: number, recipe: Recipe) => void;
  onTarget: (id: number, hex: string) => void;
  onEditing: (open: boolean) => void;
  onPreview?: (id: number, hex: string | null) => void;
  updating?: boolean;
  onResetTarget?: (id: number) => void;
  onCustomMix?: (id: number, recipe: Recipe) => void;
  onTransparency?: (id: number, t: Transparency | undefined) => void;
  onAddFilament?: () => void;
  onUnmerge: (id: number) => void;
}) {
  const name = rowName(rows, row.id);
  const corrected = C.isCorrected(recipeKey(row.recipe));
  const unc = uncalibratedIn(row.recipe, calStates);
  const uncertain = (r: Recipe) => {
    const u = uncalibratedIn(r, calStates);
    return u.length ? `${joinNames(u)} not calibrated: less certain.` : '';
  };
  // without a transparent spool the warning says it all: how far off the opaque mix is would say it again
  const opaque = !!row.transparency && row.seeThrough?.candidates.length === 0;
  const buttons = (
    <div className="insbtns">
      {!back && (
        <IconButton
          size="sm"
          icon="x"
          label="Close inspector"
          tip="Close"
          tipPos="end"
          onClick={onClose}
        />
      )}
      <IconButton
        size="sm"
        icon={hidden ? 'eye-off' : 'eye'}
        label={
          hidden ? 'Show colour in the viewer' : 'Hide colour in the viewer'
        }
        tipPos="end"
        pressed={hidden}
        onClick={() => onToggleHidden?.(row.id)}
      />
      <IconButton
        size="sm"
        className={`lockbtn ${row.locked ? 'on' : ''}`}
        icon={row.locked ? 'lock' : 'lock-open'}
        label="Keep this mix"
        tip={row.locked ? 'Choose automatically' : 'Keep this mix'}
        tipPos="end"
        pressed={row.locked}
        onClick={() => onLock(row.id)}
      />
    </div>
  );
  return (
    <div className="inspector" data-layer={row.id}>
      {back && (
        <div className="insback" data-sheet-grip>
          <Button
            variant="quiet"
            icon="arrow-left"
            aria-label="Back to palette"
            onClick={onClose}
          >
            Palette
          </Button>
          {buttons}
        </div>
      )}
      <header className="inshead">
        <div className="insswatch">
          <SplitSwatch
            model={row.target}
            print={row.previewHex}
            printDark={row.previewDark}
            {...seeSwatch(row)}
            size="lg"
          />
          <span className="ui-sides" aria-hidden="true">
            <span>Model</span>
            <span>Print</span>
          </span>
        </div>
        <div className="insname">
          <h2>{name}</h2>
          <p className="share">
            {fmtPct(row.area)} of surface
            {row.kind === 'part' && <Chip>solid part</Chip>}
            {row.transparency && (
              <Chip>
                <SeeMark row={row} chip />
              </Chip>
            )}
            {corrected && <Chip>matched to your print</Chip>}
            {row.locked && <Chip>mix kept</Chip>}
          </p>
          {!opaque && row.mapped !== undefined && (
            <p className="reach" data-testid="out-of-reach">
              Out of reach
            </p>
          )}
          {!opaque && (
            <div className="insmatch">
              <Meter de={row.de} extra={uncertain(row.recipe)} withLabel />
              {unc.length > 0 &&
                calStates.some((c) => c.state !== 'uncalibrated') && (
                  <span
                    className="calmark"
                    role="img"
                    aria-label={`Less certain: ${joinNames(unc)} not calibrated`}
                    data-tip={uncertain(row.recipe)}
                  >
                    <Icon name="circle-alert" size={16} />
                  </span>
                )}
            </div>
          )}
        </div>
        {!back && buttons}
      </header>
      {row.members.length > 1 && (
        <div className="rowtools">
          <Button size="sm" onClick={() => onUnmerge(row.id)}>
            Unmerge ({row.members.length})
          </Button>
        </div>
      )}
      <RowEditor
        row={row}
        params={params}
        mixFilaments={mixFilaments}
        onPick={onPick}
        onTarget={onTarget}
        onEditing={onEditing}
        onPreview={onPreview}
        updating={updating}
        onResetTarget={onResetTarget}
        onCustomMix={onCustomMix}
        onTransparency={onTransparency}
        onAddFilament={onAddFilament}
        uncertain={uncertain}
      />
    </div>
  );
}
