// The first three steps of the card calibration: print, how to photograph, which card plan a photo is read against.
import { CARD, type CardPlan } from '../lib/calibration/card';
import type { resolveCardPlan } from '../lib/calibration/cardPlanStore';
import {
  CARD_BACKING,
  EXPOSURE_NOTE,
  FRONT_NOTE,
  PHOTO_COUNT,
  PHOTO_PROTOCOL,
} from '../lib/calibration/photoText';
import { isDebug } from '../lib/debug';
import { filamentCalStates } from '../lib/filamentStatus';
import type { PrintEstimate } from '../lib/printEstimate';
import { printerComparable, printerKey } from '../lib/printers';
import { gramsRangeText, timeRangeText } from '../lib/printSummary';
import * as Sets from '../lib/sets';
import { CardExample } from './CardMarker';
import {
  CameraPositions,
  PHOTO_TIPS,
  PHOTO_WIDE,
  TipTile,
} from './CalibrationSteps';
import { needsWhitePaper, SetNotes } from './calibrationShared';
import { FilamentChip } from './FilamentStatus';
import { Icon } from './Icon';

export function CardPrintPane({
  printPlan,
  estimate,
  onLegend,
}: {
  printPlan: CardPlan;
  estimate: PrintEstimate | null;
  onLegend: () => void;
}) {
  const statuses = Sets.shownStatus();
  const printer = Sets.activePrinter();
  const calStates = filamentCalStates(
    statuses,
    printerComparable(printer) ? printerKey(printer) : undefined,
  );
  const filamentHex = (slot: number) =>
    Sets.activeSet().filaments.find((f) => f.slot === slot)?.hex;
  return (
    <div className="cal-cols">
      <div>
        <p className="note" data-testid="calibration-summary">
          {statuses.every((f) => f.calibrated)
            ? 'Your filament set is already calibrated; calibrate again only to refine it.'
            : statuses.some((f) => f.calibrated)
              ? 'Your filament set is partly calibrated; the filaments not yet calibrated use guessed colours.'
              : 'Your filament set is not calibrated yet.'}
        </p>
        <div className="cal-chips" aria-label="Filaments of the set">
          {calStates.map((c) => (
            <FilamentChip
              key={c.slot}
              cal={c}
              filament={
                { hex: filamentHex(c.slot) } as Parameters<
                  typeof FilamentChip
                >[0]['filament']
              }
            />
          ))}
        </div>
        <SetNotes />
        <div className="cal-tiles">
          <div className="tile" data-testid="card-time">
            <span className="tl">
              <Icon name="clock" size={14} />
              Print time
            </span>
            <span className="tv">
              {estimate ? timeRangeText(estimate.seconds) : '…'}
            </span>
            <span className="ts">estimate</span>
          </div>
          <div className="tile" data-testid="card-grams">
            <span className="tl">
              <Icon name="weight" size={14} />
              Filament
            </span>
            <span className="tv">
              {estimate ? gramsRangeText(estimate.grams) : '…'}
            </span>
            <span className="ts">
              {estimate
                ? `${estimate.filaments.filter((f) => f.grams > 0).length} spools`
                : 'estimate'}
            </span>
          </div>
        </div>
        <p className="note" data-testid="card-description">
          One upright card, {printPlan.width.toFixed(0)} x{' '}
          {printPlan.height.toFixed(0)} mm ({printPlan.footWidth.toFixed(0)} x{' '}
          {printPlan.footDepth.toFixed(0)} mm on the bed with its black foot):{' '}
          {printPlan.cells} colour patches in {printPlan.rows} rows (each{' '}
          {CARD.cellW} x {CARD.cellH} mm), chosen to pin down how each filament
          colours and how see-through it is. Between the patches stand black (
          {CARD.kStripW} mm) and white ({CARD.wStripW} mm) strips, alternating,
          so every patch has a black strip on one side and a white strip on the
          other at its own height; the app reads each patch against them, which
          cancels uneven light. The patches are printed like your models, with
          the usual walls and sparse infill behind the face (not solid). Print
          it standing up with your usual filaments and 3+ walls.
        </p>
      </div>
      <div className="cal-preview">
        <CardExample plan={printPlan} cur={-1} />
        <button className="ui-btn ghost" onClick={onLegend}>
          <Icon name="file-text" />
          Download legend .md
        </button>
      </div>
    </div>
  );
}

export function PhotoTipsPane({
  helpOpen,
  onHelpToggle,
}: {
  helpOpen: boolean;
  onHelpToggle: (open: boolean) => void;
}) {
  return (
    <div className="cal-cols tips">
      <div>
        <div className="cal-tips">
          {PHOTO_TIPS.map((t) => (
            <TipTile
              key={t.id}
              tip={t}
              extra={
                t.id === 'paper' && needsWhitePaper()
                  ? 'Required for this set.'
                  : undefined
              }
            />
          ))}
        </div>
        <div className="cal-tips wide">
          {PHOTO_WIDE.map((t) => (
            <TipTile key={t.id} tip={t} />
          ))}
        </div>
        <details
          className="cal-help"
          open={helpOpen}
          onToggle={(e) => onHelpToggle(e.currentTarget.open)}
          data-testid="card-photo-help"
        >
          <summary>Help: the photo instructions in full</summary>
          <p className="note">
            {PHOTO_COUNT} Take each photo straight on (the camera level with the
            card, square to it), the card filling most of the frame, in diffuse
            light: a window on a cloudy day, or a lamp bounced off a white wall,
            with no lamp at the mirror angle (no reflection of a lamp may show
            on the card). {FRONT_NOTE} {CARD_BACKING} {PHOTO_PROTOCOL}
            {' '}
            {EXPOSURE_NOTE} In the next step the
            card is found automatically; if the outline is off, drag a corner,
            or click the four OUTER corners of the card yourself: top left, top
            right, bottom right, bottom left (the card itself, not its foot).
            Take extra photos from slightly different positions and add each
            one.
          </p>
        </details>
      </div>
      <CameraPositions />
    </div>
  );
}

/** Which card design the photo is read against, with the ways to correct it. */
export function CardPlanSource({
  resolved,
  earlierDesign,
  onEarlierDesign,
  onAnswered,
  onImport,
}: {
  resolved: ReturnType<typeof resolveCardPlan>;
  earlierDesign: boolean;
  onEarlierDesign: (on: boolean) => void;
  /** the user chose a design when this browser had no record of the printed card */
  onAnswered: () => void;
  onImport: (file: File | undefined) => void;
}) {
  // the design name and plan code mean nothing to a user; `?debug` shows them
  const code = isDebug()
    ? ` (plan ${resolved.plan.planId}, ${resolved.plan.design})`
    : '';
  return (
    <div className="note" data-testid="card-plan-source">
      <p>
        {resolved.source === 'printed'
          ? resolved.imported
            ? 'The photo is read against the card from the legend or 3MF you loaded'
            : `The photo is read against the card you downloaded on ${new Date(resolved.printedAt ?? 0).toLocaleDateString()}`
          : resolved.source === 'earlier-design'
            ? 'The photo is read against the earlier version of the card (Dec 15 and earlier)'
            : 'The photo is read against the current card for these filaments'}
        {code}.
      </p>
      {resolved.unrecorded && (
        <p data-testid="card-plan-unrecorded">
          The app does not know which card you printed. You may have downloaded
          it earlier or on another device.{' '}
          {resolved.alternative
            ? 'The card has changed since then, so choose the one you printed, or load its legend or 3MF.'
            : 'If so, load its legend or 3MF.'}
        </p>
      )}
      {resolved.unrecorded && (
        <div className="actions wrap">
          {resolved.alternative && (
            <>
              <button
                className="ui-btn"
                data-testid="card-plan-use-current"
                onClick={() => {
                  onEarlierDesign(false);
                  onAnswered();
                }}
              >
                Use the current design
              </button>
              <button
                className="ui-btn"
                data-testid="card-plan-use-earlier"
                onClick={() => {
                  onEarlierDesign(true);
                  onAnswered();
                }}
              >
                Use the earlier design (Dec 15 and earlier)
              </button>
            </>
          )}
          <label className="ui-btn">
            Load a legend or 3MF
            <input
              type="file"
              accept=".md,.3mf,text/markdown"
              data-testid="card-plan-import"
              hidden
              onChange={(e) => {
                onImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      )}
      {resolved.alternative && !resolved.unrecorded && (
        <label>
          <input
            type="checkbox"
            checked={earlierDesign}
            onChange={(e) => onEarlierDesign(e.target.checked)}
          />{' '}
          My card was printed before the patches were chosen by material (Dec 15
          and earlier)
        </label>
      )}
    </div>
  );
}
