// The panes of the card calibration: print the card, how to photograph it, which card a photo is read against.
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
import { CAL_LABEL, filamentCalStates } from '../lib/filamentStatus';
import type { PrintEstimate } from '../lib/printEstimate';
import { printerComparable, printerKey } from '../lib/printers';
import { gramsRangeText, timeRangeText } from '../lib/printSummary';
import * as Sets from '../lib/sets';
import {
  Button,
  Checkbox,
  Disclosure,
  FileButton,
  Fold,
  LinkButton,
  Spool,
  Stat,
  Tile,
} from '../ui';
import { CardExample } from './CardMarker';
import { PHOTO_TIPS, PHOTO_WIDE } from './CalibrationSteps';
import { needsWhitePaper, SetNotes } from './calibrationShared';
import {
  DarkBehind,
  FiltersOff,
  FrontFacing,
  LightInFront,
  NoGlare,
  PaperBeside,
} from './PhotoPictures';
import { SideUp, Walls } from './PrintSymbols';

/** The set's filaments as spools (solid ring: calibrated) with one line saying how many are calibrated. */
export function CalSpools({ quiet = false }: { quiet?: boolean }) {
  const statuses = Sets.shownStatus();
  const printer = Sets.activePrinter();
  const states = filamentCalStates(
    statuses,
    printerComparable(printer) ? printerKey(printer) : undefined,
  );
  const hex = (slot: number) =>
    Sets.activeSet().filaments.find((f) => f.slot === slot)?.hex ?? '';
  const done = statuses.filter((s) => s.calibrated).length;
  return (
    <div className="ca-spools">
      <span role="group" aria-label="Filaments of the set">
        {states.map((c) => (
          <Spool
            key={c.slot}
            hex={hex(c.slot)}
            ring={c.state === 'uncalibrated' ? 'dashed' : 'solid'}
            size={32}
            label={`${c.name}, ${CAL_LABEL[c.state].toLowerCase()}`}
          />
        ))}
      </span>
      {!quiet && (
        <strong data-testid="calibration-summary">
          {done === statuses.length
            ? 'Calibrated'
            : done
              ? `${done} of ${statuses.length} calibrated`
              : 'Not calibrated yet'}
        </strong>
      )}
    </div>
  );
}

export function CardPrintPane({
  printPlan,
  estimate,
  onLegend,
}: {
  printPlan: CardPlan;
  estimate: PrintEstimate | null;
  onLegend: () => void;
}) {
  return (
    <>
      <CalSpools />
      <div className="ca-card">
        <CardExample plan={printPlan} cur={-1} corners={false} />
      </div>
      <div className="ca-facts">
        <Stat
          testId="card-time"
          icon="clock"
          label="Print time"
          value={estimate ? timeRangeText(estimate.seconds) : '…'}
          note="estimate"
        />
        <Stat
          testId="card-grams"
          icon="weight"
          label="Filament"
          value={estimate ? gramsRangeText(estimate.grams) : '…'}
          note={
            estimate
              ? `${estimate.filaments.filter((f) => f.grams > 0).length} spools`
              : 'estimate'
          }
        />
        <Tile picture={<SideUp />}>Standing up</Tile>
        <Tile picture={<Walls />}>3+ walls</Tile>
      </div>
      {needsWhitePaper() ? (
        <SetNotes />
      ) : (
        <Disclosure title="Your filaments">
          <SetNotes />
        </Disclosure>
      )}
      <Disclosure title="About the card">
        <p data-testid="card-description">
          One upright card, {printPlan.width.toFixed(0)} x{' '}
          {printPlan.height.toFixed(0)} mm ({printPlan.footWidth.toFixed(0)} x{' '}
          {(printPlan.footDepth + CARD.tabDeep).toFixed(0)} mm on the bed with
          its black foot and small tab): {printPlan.cells} colour patches in{' '}
          {printPlan.rows} rows (each {CARD.cellW} x {CARD.cellH} mm), chosen to
          pin down how each filament colours and how see-through it is. Between
          the patches stand black ({CARD.kStripW} mm) and white ({CARD.wStripW}{' '}
          mm) strips, alternating, so every patch has a black strip on one side
          and a white strip on the other at its own height; the app reads each
          patch against them, which cancels uneven light. The patches are
          printed like your models, with the usual walls and sparse infill
          behind the face (not solid).
        </p>
        <LinkButton onClick={onLegend}>Download legend .md</LinkButton>
      </Disclosure>
    </>
  );
}

/** How to take the photo, as pictures. */
export function PhotoGuide({ plan }: { plan: CardPlan }) {
  const paper = needsWhitePaper();
  return (
    <div className="ca-tiles">
      <Tile testId="tip-front" picture={<FrontFacing plan={plan} />}>
        The side with the small tab is the front
      </Tile>
      <Tile testId="tip-dark" picture={<DarkBehind />}>
        Dark cloth behind
      </Tile>
      <Tile testId="tip-light" picture={<LightInFront />}>
        Light in front
      </Tile>
      <Tile testId="tip-glare" picture={<NoGlare />}>
        Hold on white, then darken until no glare
      </Tile>
      <Tile
        testId="tip-paper"
        picture={<PaperBeside />}
        tone={paper ? 'warn' : undefined}
      >
        White paper beside{paper && '. Required for this set.'}
      </Tile>
      <Tile testId="tip-filters" picture={<FiltersOff />}>
        Live Photo and filters off
      </Tile>
    </div>
  );
}

/** The photo instructions in full. */
export function PhotoHelp() {
  return (
    <Fold summary="More about the photo">
      <ul>
        {[...PHOTO_TIPS, ...PHOTO_WIDE]
          .filter((t) => ['raw', 'exposure', 'flat', 'many'].includes(t.id))
          .map((t) => (
            <li key={t.id} data-testid={`tip-${t.id}`}>
              <strong>{t.title}.</strong> {t.text}
            </li>
          ))}
      </ul>
      <p data-testid="card-photo-help">
        {PHOTO_COUNT} Take each photo straight on (the camera level with the
        card, square to it), the card filling most of the frame, in diffuse
        light: a window on a cloudy day, or a lamp bounced off a white wall,
        with no lamp at the mirror angle (no reflection of a lamp may show on
        the card). {FRONT_NOTE} {CARD_BACKING} {PHOTO_PROTOCOL} {EXPOSURE_NOTE}{' '}
        The card is found automatically; if the outline is off, drag a corner,
        or click the four OUTER corners of the card yourself: top left, top
        right, bottom right, bottom left (the card itself, not its foot). Take
        extra photos from slightly different positions and add each one.
      </p>
    </Fold>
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
    <div className="ca-source" data-testid="card-plan-source">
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
        <Fold
          summary="Printed it earlier or on another device?"
          open={!!resolved.alternative}
        >
          <p data-testid="card-plan-unrecorded">
            The app does not know which card you printed.{' '}
            {resolved.alternative
              ? 'The card has changed since then, so choose the one you printed, or load its legend or 3MF.'
              : 'If so, load its legend or 3MF.'}
          </p>
          <div className="ca-row">
            {resolved.alternative && (
              <>
                <Button
                  data-testid="card-plan-use-current"
                  onClick={() => {
                    onEarlierDesign(false);
                    onAnswered();
                  }}
                >
                  Use the current design
                </Button>
                <Button
                  data-testid="card-plan-use-earlier"
                  onClick={() => {
                    onEarlierDesign(true);
                    onAnswered();
                  }}
                >
                  Use the earlier design (Dec 15 and earlier)
                </Button>
              </>
            )}
            <FileButton
              accept=".md,.3mf,text/markdown"
              data-testid="card-plan-import"
              onChange={(e) => {
                onImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            >
              Load a legend or 3MF
            </FileButton>
          </div>
        </Fold>
      )}
      {resolved.alternative && !resolved.unrecorded && (
        <Checkbox
          checked={earlierDesign}
          onChange={(e) => onEarlierDesign(e.target.checked)}
        >
          My card was printed before the patches were chosen by material (Dec 15
          and earlier)
        </Checkbox>
      )}
    </div>
  );
}
