// What the card dialog and the swatch dialog share.
import { useMemo, useState, useSyncExternalStore } from 'react';
import { calibrationInputs } from '../lib/calibration/inputs';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import { hasBlocking } from '../lib/calibration/photoQuality';
import {
  LOW_CONTRAST_MESSAGE,
  REQUIRE_PAPER_WHEN_LOW_CONTRAST,
  setNeedsPaper,
} from '../lib/calibration/referenceContrast';
import {
  currentMeasuredBase,
  getVersion,
  subscribe,
} from '../lib/calibration/store';
import { printerComparable, printerKey } from '../lib/printers';
import { calibratedElsewhere, setNotes } from '../lib/setNotes';
import * as Sets from '../lib/sets';
import { Button } from '../ui';

export const needsWhitePaper = (): boolean =>
  REQUIRE_PAPER_WHEN_LOW_CONTRAST ? setNeedsPaper(Sets.activeSet()) : false;

/** The footer of every step: Back at the left, the one next thing at the right. */
export function StepFooter({
  back,
  left,
  children,
}: {
  /** absent: there is nothing to go back to */
  back?: () => void;
  /** takes the place of Back */
  left?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      {left ?? (
        <Button
          className="footstart"
          icon="arrow-left"
          disabled={!back}
          onClick={back}
        >
          Back
        </Button>
      )}
      {children}
    </>
  );
}

/** The low-contrast warning and the plain notes about the active set. */
export function SetNotes() {
  // the low-contrast text has its own paragraph
  const notes = setNotes(Sets.activeSet(), {
    calibratedOn: printerComparable(Sets.activePrinter())
      ? calibratedElsewhere(
          Sets.calibrationStatus(),
          printerKey(Sets.activePrinter()),
        )
      : undefined,
  }).filter((n) => n.id !== 'paper');
  return (
    <>
      {needsWhitePaper() && (
        <p className="note bad" data-testid="low-contrast-note">
          {LOW_CONTRAST_MESSAGE}
        </p>
      )}
      {notes.length > 0 && (
        <div data-testid="set-notes">
          {notes.map((n) => (
            <p
              key={n.id}
              className={n.bad ? 'note bad' : 'note'}
              data-testid={`set-note-${n.id}`}
            >
              {n.text}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

/** A blocking photo issue stops the next step until the user overrides it for exactly these issues. */
export function usePhotoOverride(issues: QualityIssue[]) {
  const [overrideKey, setOverrideKey] = useState('');
  const blockKey = issues
    .filter((i) => i.severity === 'block')
    .map((i) => `${i.code}:${i.nubs.join(',')}`)
    .join(';');
  const blocked = hasBlocking(issues);
  const overridden = overrideKey === blockKey;
  return {
    blocked,
    overridden,
    photoOk: !blocked || overridden,
    setOverride: (on: boolean) => setOverrideKey(on ? blockKey : ''),
  };
}

/** The measurement bases of the active calibration. */
export function useBases() {
  const ver = useSyncExternalStore(subscribe, getVersion);
  // stable reference: a new object each render would re-run the measurements
  return useMemo(
    () =>
      calibrationInputs(
        { measuredBase: currentMeasuredBase() },
        Sets.activeSet(),
      ).bases,
    [ver],
  );
}

export function failureText(e: unknown): string {
  const er = e as { code?: string; message?: string };
  return er.code === 'declined'
    ? 'Download cancelled.'
    : `Failed: ${er.message ?? String(e)}`;
}
