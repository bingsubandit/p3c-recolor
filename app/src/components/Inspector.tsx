import { joinNames } from '../lib/joinNames';
import { uncalibratedIn, type FilamentCal } from '../lib/filamentStatus';
import * as C from '../lib/corrections';
import { recipeKey, type OptimizerParams } from '../lib/optimizer';
import type { Transparency } from '../lib/palette';
import type { Recipe } from '../lib/types';
import { Button, Chip, Icon, IconButton, Meter, SplitSwatch } from '../ui';
import { fmtPct, rowName, type MixFilament, type Row } from './PalettePanel';
import { RowEditor } from './RowEditor';
import { SeeThrough } from './SeeThrough';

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
  onLock,
  onToggleHidden,
  onPick,
  onTarget,
  onEditing,
  onResetTarget,
  onCustomMix,
  onTransparency,
  onUnmerge,
}: {
  row: Row;
  rows: Row[];
  params: OptimizerParams;
  mixFilaments?: MixFilament[];
  calStates?: FilamentCal[];
  hidden?: boolean;
  onClose: () => void;
  onLock: (id: number) => void;
  onToggleHidden?: (id: number) => void;
  onPick: (id: number, recipe: Recipe) => void;
  onTarget: (id: number, hex: string) => void;
  onEditing: (open: boolean) => void;
  onResetTarget?: (id: number) => void;
  onCustomMix?: (id: number, recipe: Recipe) => void;
  onTransparency?: (id: number, t: Transparency | undefined) => void;
  onUnmerge: (id: number) => void;
}) {
  const name = rowName(rows, row.id);
  const corrected = C.isCorrected(recipeKey(row.recipe));
  const unc = uncalibratedIn(row.recipe, calStates);
  const uncertain = (r: Recipe) => {
    const u = uncalibratedIn(r, calStates);
    return u.length
      ? `${joinNames(u)} ${u.length > 1 ? 'are' : 'is'} not calibrated, so this prediction is less certain.`
      : '';
  };
  return (
    <div className="inspector" data-layer={row.id}>
      <header className="inshead">
        <div className="insswatch">
          <SplitSwatch model={row.target} print={row.previewHex} size="lg" />
          <span className="ui-sides" aria-hidden="true">
            <span>Model</span>
            <span>Print</span>
          </span>
        </div>
        <div className="insname">
          <h2>{name}</h2>
          <p className="share" title="Share of surface area">
            {fmtPct(row.area)} of surface
            {row.kind === 'part' && (
              <Chip title="A solid part: it is printed through its volume, not only on the surface">
                solid part
              </Chip>
            )}
            {row.transparency && (
              <Chip
                title={
                  row.seeThrough?.slot !== undefined
                    ? 'Printed through its volume in a clear or tinted filament. The colour shown is an estimate, not calibrated.'
                    : 'The set has no clear or tinted filament, so this part is exported opaque.'
                }
              >
                {row.seeThrough?.slot !== undefined
                  ? 'see-through (estimate)'
                  : 'see-through (no filament)'}
              </Chip>
            )}
            {corrected && (
              <Chip title="The predicted print of this mix uses a colour recorded after printing. It applies to every project that uses this mix.">
                print correction applied
              </Chip>
            )}
          </p>
          {!row.seeThrough && (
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
        <div className="insbtns">
          <IconButton
            size="sm"
            icon="x"
            label="Close inspector"
            tip="Close (back to the print summary)"
            tipPos="end"
            onClick={onClose}
          />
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
            tip={
              row.locked
                ? 'Mix kept. Click for automatic.'
                : 'Keep this mix: re-optimising leaves it alone'
            }
            tipPos="end"
            pressed={row.locked}
            onClick={() => onLock(row.id)}
          />
        </div>
      </header>
      {row.locked && (
        <p className="lockbanner" role="status">
          <Icon name="lock" size={14} />
          Mix kept. Click the lock for automatic.
        </p>
      )}
      {row.members.length > 1 && (
        <div className="rowtools">
          <Button size="sm" onClick={() => onUnmerge(row.id)}>
            Unmerge ({row.members.length})
          </Button>
        </div>
      )}
      {row.kind === 'part' && onTransparency && (
        <SeeThrough row={row} onChange={onTransparency} />
      )}
      {row.seeThrough?.slot === undefined && (
        <RowEditor
          row={row}
          params={params}
          mixFilaments={mixFilaments}
          onPick={onPick}
          onTarget={onTarget}
          onEditing={onEditing}
          onResetTarget={onResetTarget}
          onCustomMix={onCustomMix}
          uncertain={uncertain}
        />
      )}
    </div>
  );
}
