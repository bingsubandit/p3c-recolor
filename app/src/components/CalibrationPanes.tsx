// The panes of the card calibration: print the card, how to photograph it, which card was printed.
import { type CardPlan } from '../lib/calibration/card';
import { CAL_LABEL, filamentCalStates } from '../lib/filamentStatus';
import type { PrintEstimate } from '../lib/printEstimate';
import { printerComparable, printerKey } from '../lib/printers';
import { totalGramsText, timeText } from '../lib/printSummary';
import * as Sets from '../lib/sets';
import { Button, FileButton, Message, Segmented, Spool, Stat, Tile } from '../ui';
import { CardExample } from './CardMarker';
import { PHOTO_LABELS } from './CalibrationSteps';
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
  downloaded,
  busy,
  onDownload,
  onOpenSetup,
}: {
  printPlan: CardPlan;
  estimate: PrintEstimate | null;
  downloaded: boolean;
  busy: boolean;
  onDownload: () => void;
  onOpenSetup?: () => void;
}) {
  return (
    <>
      <CalSpools />
      <div className="ca-card">
        <CardExample plan={printPlan} cur={-1} corners={false} />
      </div>
      <div className="ca-row ca-center">
        <Button icon="download" disabled={busy} onClick={onDownload}>
          Download card
        </Button>
        {onOpenSetup && (
          <Button variant="quiet" icon="upload" onClick={onOpenSetup}>
            Load calibration file
          </Button>
        )}
      </div>
      {downloaded && <Message kind="done">Print it, then come back.</Message>}
      <div className="ca-facts">
        <Stat
          testId="card-time"
          icon="clock"
          label="Print time"
          value={estimate ? timeText(estimate.seconds) : '…'}
          note="estimate"
        />
        <Stat
          testId="card-grams"
          icon="weight"
          label="Filament"
          value={estimate ? totalGramsText(estimate.grams) : '…'}
          note={
            estimate
              ? `${estimate.filaments.filter((f) => f.grams > 0).length} spools`
              : 'estimate'
          }
        />
        <Tile picture={<SideUp />}>Standing up</Tile>
        <Tile picture={<Walls />}>3+ walls</Tile>
      </div>
      <SetNotes />
    </>
  );
}

/** How to take the photo, as pictures. */
export function PhotoGuide({ plan }: { plan: CardPlan }) {
  const paper = needsWhitePaper();
  return (
    <div className="ca-tiles">
      <Tile testId="tip-front" picture={<FrontFacing plan={plan} />}>
        {PHOTO_LABELS.front}
      </Tile>
      <Tile testId="tip-dark" picture={<DarkBehind />}>
        {PHOTO_LABELS.dark}
      </Tile>
      <Tile testId="tip-light" picture={<LightInFront />}>
        {PHOTO_LABELS.light}
      </Tile>
      <Tile testId="tip-glare" picture={<NoGlare />}>
        {PHOTO_LABELS.glare}
      </Tile>
      <Tile
        testId="tip-paper"
        picture={<PaperBeside />}
        tone={paper ? 'warn' : undefined}
      >
        {PHOTO_LABELS.paper}
        {paper && '. Required for this set.'}
      </Tile>
      <Tile testId="tip-filters" picture={<FiltersOff />}>
        {PHOTO_LABELS.filters}
      </Tile>
    </div>
  );
}

/**
 * Which card was printed, asked only when the app cannot tell: the two designs as pictures when they differ, and
 * the card's own file (3MF) for any other.
 */
export function CardChoice({
  plans,
  picked,
  onPick,
  onImport,
}: {
  /** the newer and the older design, when both are possible */
  plans?: { newer: CardPlan; older: CardPlan };
  picked?: 'newer' | 'older';
  onPick: (which: 'newer' | 'older') => void;
  onImport: (file: File | undefined) => void;
}) {
  const picture = (plan: CardPlan) => (
    <span aria-hidden="true" className="ca-card">
      <CardExample plan={plan} cur={-1} corners={false} />
    </span>
  );
  return (
    <>
      {plans && (
        <>
          <h3>Which card did you print?</h3>
          <Segmented
            name="Which card did you print?"
            className="ca-cards"
            value={picked ?? ''}
            options={[
              {
                value: 'newer',
                label: 'Newer card',
                picture: picture(plans.newer),
              },
              {
                value: 'older',
                label: 'Older card',
                picture: picture(plans.older),
              },
            ]}
            onChange={(v) => v && onPick(v)}
          />
        </>
      )}
      <div className="ca-row ca-end">
        <FileButton
          accept=".3mf,.md,text/markdown"
          data-testid="card-plan-import"
          title="Load the 3MF of the card you printed"
          onChange={(e) => {
            onImport(e.target.files?.[0]);
            e.target.value = '';
          }}
        >
          Other card
        </FileButton>
      </div>
    </>
  );
}
