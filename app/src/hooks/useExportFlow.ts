/**
 * Export: `useExportFlow` is Export being asked for (wait for the finished estimate and the sloped faces'
 * colours, then open the checklist); `useExportFile` is what the checklist shows and the file it saves.
 */
import { useMemo, useRef, useState, type RefObject } from 'react';
import {
  wantedDark,
  wantedPercent,
  type Row,
} from '../components/PalettePanel';
import { saveFile } from '../lib/download';
import { buildChecklist } from '../lib/exportChecklist';
import { hasRecipe } from '../lib/optimizer';
import { P3C_ID, type processSettings } from '../lib/printers';
import type { PlacedObject } from '../lib/scene/scene';
import { isShare } from '../lib/scene/share';
import * as Sets from '../lib/sets';
import { droppedByJoin, type Dropped } from '../lib/threemf/assemble';
import { exportScene } from '../lib/threemf/export';
import { exportInWorker } from '../lib/threemf/exportRun';
import type { RawModel } from '../lib/threemf/load';
import {
  ensureTopRecipes,
  hurryBackground,
  type slopedRecipesNeeded,
  topRecipesReady,
} from '../lib/topRecipe';
import type { trustState } from '../lib/trust';
import type { ColorAssignment, Recipe } from '../lib/types';
import type { createProjectHistory } from '../lib/undo/store';
import type { useOrientation } from './useOrientation';

export function useExportFlow({
  history,
  layerHeight,
  settled,
  recipes,
  slopedNeededRef,
  takeFinishedEstimate,
  setInfo,
  onReady,
}: {
  history: ReturnType<typeof createProjectHistory>;
  layerHeight: ReturnType<typeof processSettings>['layerHeight'];
  settled: () => Promise<void>;
  recipes: Record<number, Recipe>;
  /** the sloped faces' mixes for these recipes, as of the newest render */
  slopedNeededRef: RefObject<
    (recipes: Record<number, Recipe>) => ReturnType<typeof slopedRecipesNeeded>
  >;
  /** solves again with the finished estimate and returns what that gives */
  takeFinishedEstimate: () => Record<number, Recipe>;
  setInfo: (text: string | null, o?: { sticky?: boolean }) => void;
  /** the checklist may open, for a file made with these recipes */
  onReady: (recipes: Record<number, Recipe>) => void;
}) {
  // Export needs the finished colour estimate: wait for it, solve the unlocked colours again with it, then open the
  // checklist. When the estimate failed, the export goes on with the simplified preview and says so.
  const [exportWaiting, setExportWaiting] = useState<
    'estimate' | 'slopes' | null
  >(null);
  const exportAbort = useRef<AbortController | null>(null);
  const cancelExportWait = () => exportAbort.current?.abort();
  // what of the files' own settings a project of several drops
  const [dropped, setDropped] = useState<Dropped | null>(null);
  const droppedNote = async (): Promise<Dropped | null> => {
    const all = history.state.objects;
    if (all.length < 2 && !(all[0] && isShare(all[0].source.loaded)))
      return null;
    const zips = new Set(
      all.flatMap(
        (o) =>
          (o.source.loaded.raw as Partial<RawModel> | undefined)?.zip ?? [],
      ),
    );
    return droppedByJoin([...zips], String(layerHeight));
  };
  const requestExport = async () => {
    setDropped(await droppedNote());
    let assigned: Record<number, Recipe> | undefined;
    // the export is made of the orientation on screen: its job may still be running
    await settled();
    if (Sets.getEstimateState() === 'provisional') {
      const ac = new AbortController();
      exportAbort.current = ac;
      setExportWaiting('estimate');
      let st: Awaited<ReturnType<typeof Sets.finishEstimate>>;
      try {
        st = await Sets.finishEstimate(ac.signal);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') throw e;
        return; // cancelled: the estimate carries on in the background
      } finally {
        if (exportAbort.current === ac) exportAbort.current = null;
        setExportWaiting(null);
      }
      assigned = takeFinishedEstimate();
      setInfo(st === 'simplified' ? 'Rough estimate: no transparency' : null, {
        sticky: true,
      });
    }
    // the sloped faces' colours of a new table: wait for them here, with their progress
    const used = Object.values(assigned ?? recipes).filter((r) => hasRecipe(r));
    const sloped = slopedNeededRef.current(assigned ?? recipes);
    if (!topRecipesReady(sloped)) {
      const ac = new AbortController();
      exportAbort.current = ac;
      setExportWaiting('slopes');
      const release = hurryBackground();
      await Promise.race([
        ensureTopRecipes(used, sloped),
        new Promise<void>((done) =>
          ac.signal.addEventListener('abort', () => done()),
        ),
      ]);
      release();
      if (exportAbort.current === ac) exportAbort.current = null;
      setExportWaiting(null);
      if (ac.signal.aborted) return; // cancelled: the bake carries on in the background
    }
    onReady(assigned ?? recipes);
  };
  return {
    exportWaiting,
    cancelExportWait,
    dropped,
    setDropped,
    requestExport,
  };
}

export function useExportFile({
  showChecklist,
  fset,
  printer,
  settings,
  rows,
  trust,
  objects,
  oriented,
  assignments,
  recipes,
  seeExtruders,
  slopedNeededRef,
  baseName,
}: {
  showChecklist: boolean;
  fset: ReturnType<typeof Sets.activeSet>;
  printer: ReturnType<typeof Sets.activePrinter>;
  settings: ReturnType<typeof processSettings>['settings'];
  rows: Row[];
  trust: ReturnType<typeof trustState>;
  objects: readonly PlacedObject[];
  oriented: ReturnType<typeof useOrientation>['objects'];
  assignments: ColorAssignment[];
  recipes: Record<number, Recipe>;
  seeExtruders: number[];
  /** the sloped faces' mixes for these recipes, as of the newest render */
  slopedNeededRef: RefObject<
    (recipes: Record<number, Recipe>) => ReturnType<typeof slopedRecipesNeeded>
  >;
  /** the file name without the printer's suffix */
  baseName: string;
}) {
  // the P3C keeps its file name; other printers are named after the profile
  const exportSuffix =
    printer.builtin || (!printer.template && printer.modelId === P3C_ID)
      ? '_P3C'
      : '_' + printer.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const checklist = useMemo(
    () =>
      showChecklist
        ? buildChecklist({
            filaments: fset.filaments,
            physicalSlots: printer.physicalSlots,
            printerName: printer.name,
            settings,
            layers: rows.map((r) => ({
              id: r.id,
              recipe: r.recipe,
              de: r.de,
              transparency: r.transparency,
              target: r.target,
              preview: r.previewHex,
              previewDark: r.previewDark,
              targetDark: wantedDark(r.target, wantedPercent(r)),
              seeThroughSlot: r.seeThrough?.slot,
            })),
            trust,
          })
        : null,
    [showChecklist, fset, printer, settings, rows, trust],
  );
  /** the exporter for the dialog: resolves with the file, or rejects with the reason it refuses */
  const buildExport = async (signal: AbortSignal) => {
    // the same top recipes as the preview, also when asked for before they were computed
    const release = hurryBackground();
    try {
      await ensureTopRecipes(
        assignments.map((a) => a.recipe),
        slopedNeededRef.current(recipes),
      );
    } finally {
      release();
    }
    signal.throwIfAborted();
    return exportScene(
      objects.map((o, i) => ({
        model: oriented[i].model!,
        colours: o.colours,
        name: o.name,
      })),
      assignments,
      {
        seeThroughExtruders: seeExtruders,
        topRecipe: true,
        onTopReport: (r) => console.info('top recipe export', r),
      },
      (job) => exportInWorker(job, signal),
    );
  };
  const saveExport = async (bytes: Uint8Array) => {
    const r = await saveFile(
      `${baseName}${exportSuffix}.3mf`,
      bytes,
      'model/3mf',
    );
    return { note: r.note };
  };

  return { exportSuffix, checklist, buildExport, saveExport };
}
