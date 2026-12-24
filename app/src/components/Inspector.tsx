import { joinNames } from '../lib/joinNames';
import { uncalibratedIn, type FilamentCal } from '../lib/filamentStatus';
import * as C from '../lib/corrections';
import { recipeKey, type OptimizerParams } from '../lib/optimizer';
import type { Transparency } from '../lib/palette';
import type { Recipe } from '../lib/types';
import { Icon } from './Icon';
import { Meter } from '../ui/Meter';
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
        <div
          className="sw-pair large"
          role="group"
          aria-label="Target colour and what will print"
        >
          <span
            className="sw bordered"
            style={{ background: row.target }}
            role="img"
            aria-label={`Target colour ${row.target.toUpperCase()}`}
          />
          <span
            className="sw bordered"
            style={{ background: row.previewHex }}
            role="img"
            aria-label={`Will print ${row.previewHex.toUpperCase()}`}
          />
          <Icon name="arrow-right" size={14} className="pairarrow" />
        </div>
        <div className="insname">
          <h2>{name}</h2>
          <p className="share" title="Share of surface area">
            {fmtPct(row.area)} of surface
            {row.kind === 'part' && (
              <span
                className="badge part"
                title="A solid part: it is printed through its volume, not only on the surface"
              >
                solid part
              </span>
            )}
            {row.transparency && (
              <span
                className="badge part"
                title={
                  row.seeThrough?.slot !== undefined
                    ? 'Printed through its volume in a clear or tinted filament. The colour shown is an estimate, not calibrated.'
                    : 'The set has no clear or tinted filament, so this part is exported opaque.'
                }
              >
                {row.seeThrough?.slot !== undefined
                  ? 'see-through (estimate)'
                  : 'see-through (no filament)'}
              </span>
            )}
            {corrected && (
              <span
                className="badge corr"
                title="The predicted print of this mix uses a colour recorded after printing. It applies to every project that uses this mix."
              >
                print correction applied
              </span>
            )}
          </p>
          {!row.seeThrough && (
            <div className="insmatch">
              <Meter de={row.de} extra={uncertain(row.recipe)} withLabel />
              {unc.length > 0 && (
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
          <button
            type="button"
            className="iconbtn"
            aria-label="Close inspector"
            title="Close (back to the print summary)"
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
          <button
            type="button"
            className={`iconbtn ${hidden ? 'on' : ''}`}
            aria-label={
              hidden ? 'Show colour in the viewer' : 'Hide colour in the viewer'
            }
            aria-pressed={hidden}
            onClick={() => onToggleHidden?.(row.id)}
          >
            <Icon name={hidden ? 'eye-off' : 'eye'} />
          </button>
          <button
            type="button"
            className={`iconbtn lockbtn ${row.locked ? 'on' : ''}`}
            aria-label="Keep this mix"
            aria-pressed={row.locked}
            title={
              row.locked
                ? 'Mix kept. Click for automatic.'
                : 'Keep this mix: re-optimising leaves it alone'
            }
            onClick={() => onLock(row.id)}
          >
            <Icon
              name={row.locked ? 'lock' : 'lock-open'}
              className={row.locked ? 'fill' : ''}
            />
          </button>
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
          <button className="ghost small" onClick={() => onUnmerge(row.id)}>
            Unmerge ({row.members.length})
          </button>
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
