/**
 * The colours solved again after a change made elsewhere: stale recipes, a filament or setup change, another tab,
 * undo and redo, the print corrections, a finished re-bake or estimate. After an export such a change asks first.
 *
 * Ordering invariants (the history itself is the only state):
 * - `installed` is the document a load, an undo or a redo put there (shared with opening, which writes it too): a
 *   change of the app's own replaces that state instead of adding a step.
 * - Undo and redo, synchronously: cancel what is loading, step, mark `installed`, then `afterStep` (the re-bake
 *   cause, then the setup of that state).
 * - The setup observer sets `setupToken` and `rebakeCause` before `rederivePending`, which copies the cause into
 *   `reoptPending`.
 * - `takeFinishedEstimate` marks the finished re-bake as seen, then solves, then re-mixes; otherwise the re-bake
 *   effect solves a second time.
 * - Effects run in declaration order: the stale refresh before the setup observer, the debounced re-mix before the
 *   re-bake effect.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { useGesture } from '../lib/undo/react';
import { sceneAreas, type PlacedObject } from '../lib/scene/scene';
import { createProjectHistory, type ProjectDoc } from '../lib/undo/store';
import type { Token } from '../lib/undo/history';
import { REOPT_DEBOUNCE_MS } from '../lib/reoptDebounce';
import * as Sets from '../lib/sets';
import type { SetupState } from '../lib/sets';
import { followOtherTabs } from '../lib/userState/runtime';
import {
  cancelRefine,
  requestRefine,
  getRefineBusy,
  subscribeRefineBusy,
} from '../lib/calibration/refine';
import * as Corr from '../lib/corrections';
import { changedColours, forceChange, recipesHash } from '../lib/exportGuard';
import {
  remapLocks,
  solve,
  type SeeThroughSlotFn,
  type PaletteState,
} from '../lib/palette';
import { refreshStale } from '../lib/staleRefresh';
import { seeMatchOf } from '../lib/sheetOf';
import {
  getTableEpoch,
  hasRecipe,
  type OptimizerParams,
} from '../lib/optimizer';
import type { LoadedModel, Recipe } from '../lib/types';

export function useResolve({
  history,
  installed,
  gesture,
  doc: { objects, pal, params },
  model,
  stale,
  areas,
  shapes,
  seeFn,
  setInfo,
  setupVersion,
  tableEpoch,
  calActive,
  corrVersion,
  estimateState,
}: {
  history: ReturnType<typeof createProjectHistory>;
  /** the document a load, an undo or a redo installed */
  installed: RefObject<ProjectDoc | null>;
  gesture: ReturnType<typeof useGesture>;
  /** the present document, as rendered */
  doc: Pick<ProjectDoc, 'objects' | 'pal' | 'params'>;
  model: LoadedModel | null;
  /** the palette's recipes are of another table */
  stale: boolean;
  areas: ReturnType<typeof sceneAreas>;
  shapes: readonly unknown[];
  seeFn: SeeThroughSlotFn;
  setInfo: (text: string | null) => void;
  setupVersion: number;
  tableEpoch: number;
  calActive: boolean;
  corrVersion: number;
  estimateState: ReturnType<typeof Sets.getEstimateState>;
}) {
  /** A change the app makes on its own: one labelled step, or none while the present is a restored state. */
  const systemChange = useCallback(
    (label: string, next: ProjectDoc) => {
      if (history.state === installed.current) {
        history.replace(next);
      } else if (
        // what a setup change makes stale is part of that change
        !(setupToken.current && history.amend(setupToken.current, () => next))
      )
        history.commit(next, label);
    },
    [history],
  );
  // the table of a setup that undo or redo just put back is still being made active: its palette is not stale
  const settling = Sets.isApplyingSetup();
  useEffect(() => {
    if (!stale || !shapes.length || settling) return;
    const d = history.state;
    systemChange('Update colours for the new filaments', {
      ...d,
      pal: refreshStale(d.pal, areas, d.params, seeFn, seeMatchOf(d.objects)),
    });
    // `pal` and `setupVersion` are triggers: the colours are refreshed again after any change of them while stale
  }, [
    stale,
    shapes,
    pal,
    settling,
    setupVersion,
    history,
    seeFn,
    systemChange,
  ]);

  // after a calibration the recipes the palette uses are re-baked at the finer noise target in the background
  // (lib/calibration/refine.ts); the table swap that follows re-solves and previews as any table change does
  useEffect(() => {
    if (!stale)
      requestRefine(
        Object.values(pal.recipes).filter((r) => hasRecipe(r)),
        {
          // a locked or hand-set group is not chosen by the optimizer, so its target has no near candidates
          hexes: Object.entries(pal.targets)
            .filter(([e]) => !pal.locked.includes(+e))
            .map(([, hex]) => hex),
          lambda: pal.lambda,
        },
      );
  }, [
    pal.recipes,
    pal.targets,
    pal.locked,
    pal.lambda,
    stale,
    tableEpoch,
    calActive,
  ]);
  useEffect(() => cancelRefine, []);

  /** The forced solve of the current palette against the table in effect (what a re-solve would apply). */
  const solveAgain = (hook = true) => {
    const rec = solve(pal, areas, params, {
      force: true,
      seeThroughSlot: seeFn,
      see: seeMatchOf(objects),
    }).recipes;
    return hook && window.__p3cForceResolveChange
      ? forceChange(pal, areas, rec)
      : rec;
  };
  const solveAgainRef = useRef(solveAgain);
  solveAgainRef.current = solveAgain;
  const solved = (
    next: PaletteState,
    force: boolean,
    p: OptimizerParams = params,
    of: readonly PlacedObject[] = history.state.objects,
  ): PaletteState => ({
    ...next,
    recipes: solve(next, areas, p, {
      force,
      seeThroughSlot: seeFn,
      see: seeMatchOf(of),
    }).recipes,
  });
  /**
   * A user edit as one undo step. `solve` fills the colours that lack a recipe ('missing') or solves every
   * unlocked colour again ('all'); `extra` changes other parts of the document in the same step. With a `key`
   * the edit is part of a gesture: the steps of one gesture are one.
   */
  const edit = (
    label: string,
    next: PaletteState,
    o: {
      solve?: 'missing' | 'all';
      key?: string;
      extra?: Partial<ProjectDoc>;
    } = {},
  ) => {
    const d: ProjectDoc = {
      ...history.state,
      ...o.extra,
      pal: o.solve
        ? solved(next, o.solve === 'all', o.extra?.params ?? params)
        : next,
    };
    if (o.key) gesture.change(o.key, label, d);
    else history.commit(d, label);
  };
  /** The step that holds the last setup change, while it is the newest: the colours the change made stale join it. */
  const setupToken = useRef<Token | null>(null);
  const solvedRef = useRef(solved);
  solvedRef.current = solved;
  /** A kept mix whose filament the new set does not have is solved again: say so. */
  const sayReleased = useCallback(
    (before: PaletteState, after: PaletteState) => {
      const n = before.locked.filter((e) => !after.locked.includes(e)).length;
      if (n)
        setInfo(
          n === 1
            ? '1 kept mix released: filament not in this set'
            : `${n} kept mixes released: filaments not in this set`,
        );
    },
    [],
  );
  /**
   * The corrections change as soon as the setup is written, but the setup joins the history only once its table is
   * in effect. A re-solve requested in between was tied to the step before; it belongs to the step that arrives.
   */
  const rederivePending = () => {
    const c = rebakeCause.current;
    if (c && reoptPending.current.derived)
      reoptPending.current = {
        ...reoptPending.current,
        token: c.token,
        derived: { join: c.join },
      };
  };
  useEffect(() => {
    Sets.setSetupObserver(({ state, label, first }) => {
      const d = history.state;
      if (d.setup === state) return;
      // kept mixes follow their filaments to the new slot numbers, in the same step; a released one is solved
      // at once (the new set's table is in effect)
      const withSetup = (x: ProjectDoc): ProjectDoc => {
        if (!x.setup) return { ...x, setup: state };
        const pal = remapLocks(
          x.pal,
          Sets.slotKeys(x.setup),
          Sets.slotKeys(state),
        );
        return {
          ...x,
          setup: state,
          pal:
            pal === x.pal
              ? pal
              : solvedRef.current(pal, false, x.params, x.objects),
        };
      };
      const next = withSetup(d);
      sayReleased(d.pal, next.pal);
      if (label === null) {
        history.replace(next);
        return;
      }
      const t = setupToken.current;
      if (!first && t && history.amend(t, withSetup)) {
        rebakeCause.current = { token: history.token(), join: true };
        rederivePending();
        return;
      }
      const before = history.token();
      history.commit(next, label);
      const after = history.token();
      setupToken.current = after.step !== before.step ? after : null;
      rebakeCause.current = { token: after, join: setupToken.current !== null };
      rederivePending();
    });
    return () => Sets.setSetupObserver(null);
  }, [history]);
  // palettes whose unlocked mixes were solved for other filaments than their state now names: solved again when
  // undo or redo puts one back
  const outdated = useRef(new WeakSet<PaletteState>());
  const [redrawAt, setRedrawAt] = useState<Token | null>(null);
  // another tab's printers and filament sets go into every state of the timeline, so undo here leaves them alone
  useEffect(() => {
    Sets.setSetupRebaseListener((rebase) => {
      const open = installed.current === history.state;
      const before = history.state.pal;
      history.rebase((d) => {
        const setup = d.setup && rebase(d.setup);
        if (!d.setup || !setup || setup === d.setup) return d;
        // each state's kept mixes are relative to its own setup
        const pal = remapLocks(
          d.pal,
          Sets.slotKeys(d.setup),
          Sets.slotKeys(setup),
        );
        const next =
          pal === d.pal
            ? pal
            : solvedRef.current(pal, false, d.params, d.objects);
        if (
          outdated.current.has(d.pal) ||
          Sets.setFilaments(d.setup) !== Sets.setFilaments(setup)
        )
          outdated.current.add(next);
        return { ...d, setup, pal: next };
      });
      sayReleased(before, history.state.pal);
      if (open) installed.current = history.state;
    });
    return () => Sets.setSetupRebaseListener(null);
  }, [history]);
  useEffect(followOtherTabs, []);
  // Undo and redo put the setup of the step back with its palette (no solve: the recipes were drawn with it)
  const restoreSetup = (from: SetupState | null) => {
    const s = history.state.setup;
    const applied =
      s && from && s !== from
        ? Sets.restoreSetupState(s, from)
        : Promise.resolve();
    const token = history.token();
    if (outdated.current.has(history.state.pal))
      void applied.then(() => setRedrawAt(token));
  };
  // once the setup of that state is in effect: unlocked mixes are derived, locked ones stay
  useEffect(() => {
    if (!redrawAt || redrawAt.travel !== history.token().travel) return;
    const d = history.state;
    const next = { ...d, pal: solvedRef.current(d.pal, true, d.params) };
    history.replace(next);
    installed.current = next;
  }, [redrawAt, history]);
  // the records were replaced as a whole (setup cleared or put back): the document takes the setup now in effect,
  // with the palette it had before a clear that is taken back, else with kept mixes carried over and the rest
  // solved again
  const takeReloaded = (before?: PaletteState) => {
    const d = history.state;
    const setup = Sets.getSetupState();
    const carried =
      before ??
      (d.setup
        ? remapLocks(d.pal, Sets.slotKeys(d.setup), Sets.slotKeys(setup))
        : d.pal);
    history.replace({
      ...d,
      setup,
      ...(model
        ? { pal: before ?? solvedRef.current(carried, true, d.params) }
        : {}),
    });
    installed.current = history.state;
  };
  /** Whether the step at `token` (default: the present one) is the setup change that is still the newest step. */
  const causedBySetup = () =>
    setupToken.current !== null &&
    setupToken.current.step === history.token().step;
  /** Where the background re-bake of the table was asked for: the newest step then, or the state restored. */
  const rebakeCause = useRef<{ token: Token; join: boolean } | null>(null);
  /**
   * Re-solve the unlocked colours as the consequence of a change the user made earlier (a filament change, the
   * corrections): it joins that change's step while that is the newest, is a step of its own after other
   * edits, and is dropped when the user has stepped back or forward since the request (`token`), because the
   * state it was asked for is gone. A restored state takes it without a step, like any normaliser.
   */
  const followUp = (token: Token, label: string, join: boolean) => {
    const derive = (d: ProjectDoc): ProjectDoc => ({
      ...d,
      pal: solved(d.pal, true, d.params),
    });
    if (history.state === installed.current) {
      if (token.travel !== history.token().travel) return;
      const next = derive(history.state);
      history.replace(next);
      installed.current = next;
    } else history.followUp(token, label, derive, join);
  };
  /** Solve every unlocked colour again. A `token` makes it a late result of an earlier step, dropped if that step is no longer current. */
  const reoptimizeAll = (
    label = 'Re-mix all colours',
    token: Token | null = null,
  ) => {
    if (token)
      history.amend(token, (d) => ({
        ...d,
        pal: solved(d.pal, true, d.params),
      }));
    else edit(label, pal, { solve: 'all' });
  };
  // Slider and by-eye corrections re-solve the unlocked colors on their own, once after the user stops
  // changing them. 300 ms: longer than the gap between slider-drag events and key repeats, short enough to feel
  // immediate. The ref makes the timer call the newest closure (latest pal/params).
  const reoptRef = useRef(reoptimizeAll);
  reoptRef.current = reoptimizeAll;
  const reoptPending = useRef<{
    label: string;
    token: Token | null;
    /** an update the app derives from a change (not a user's own step): see `followUp` */
    derived?: { join: boolean };
  }>({
    label: '',
    token: null,
  });
  const [reoptTick, setReoptTick] = useState(0);
  const lastCorrVersion = useRef(corrVersion);
  useEffect(() => {
    if (corrVersion === lastCorrVersion.current) return;
    lastCorrVersion.current = corrVersion;
    reoptPending.current = {
      label: 'Update colours for the print corrections',
      token: history.token(),
      derived: { join: causedBySetup() },
    };
    setReoptTick((t) => t + 1);
  }, [corrVersion]);
  useEffect(() => {
    if (reoptTick === 0 || !shapes.length) return;
    const id = setTimeout(() => {
      const { label, token, derived } = reoptPending.current;
      guardedRef.current(label, token, derived);
    }, REOPT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [reoptTick, shapes]);
  // a background re-bake of the table after a filament change finished: solve the unlocked colours again
  const rebakeDone = useSyncExternalStore(
    Sets.subscribeRebake,
    Sets.getRebakeDone,
  );
  const lastRebake = useRef(rebakeDone);
  // What an export was made with (a hash of the assignment and the table epoch). A table that arrives afterwards
  // (a calibration, an edit of the filaments) must not change those colours silently: a change waits for the
  // user's choice.
  const [exported, setExported] = useState<{
    hash: string;
    epoch: number;
    corr: number;
  } | null>(null);
  const [lateEstimate, setLateEstimate] = useState(false);
  const refining = useSyncExternalStore(subscribeRefineBusy, getRefineBusy);
  // no table is on its way: only then does a count of better mixes stand
  const tableFinal = estimateState === 'finished' && !settling && !refining;
  /** the colours the notice offers to change: the same solve that accepting it applies */
  const lateColours = useMemo(
    () =>
      lateEstimate && tableFinal ? changedColours(pal, areas, solveAgain()) : 0,
    [lateEstimate, tableFinal, pal, areas, params, tableEpoch, corrVersion],
  );
  /** The usual re-solve of the unlocked colours, unless it would change what was exported: then ask first. */
  const guardedReopt = (
    label = 'Update colours for the new estimate',
    token: Token | null = null,
    derived?: { join: boolean },
  ) => {
    if (exported !== null && exported.hash === recipesHash(pal.recipes)) {
      if (exported.epoch === tableEpoch) {
        // the export (or Keep) already decided on this table and these corrections: a late call changes nothing
        if (exported.corr === Corr.getVersion()) return;
      } else {
        // the quick preview's mixes are not what an export would use: the finished estimate comes through here again
        if (Sets.getEstimateState() !== 'finished') return;
        if (changedColours(pal, areas, solveAgain()) > 0) {
          setLateEstimate(true);
          return;
        }
      }
    }
    if (derived && token) followUp(token, label, derived.join);
    else reoptimizeAll(label, token);
  };
  const guardedRef = useRef(guardedReopt);
  guardedRef.current = guardedReopt;
  useEffect(() => {
    if (rebakeDone === lastRebake.current) return;
    lastRebake.current = rebakeDone;
    if (model) {
      // the re-bake belongs to the change that started it, or to the state undo or redo put back
      const c = rebakeCause.current ?? { token: history.token(), join: false };
      guardedRef.current(undefined, c.token, { join: c.join });
    }
  }, [rebakeDone, model, history]);
  // an edit after the export makes the recorded export obsolete: re-solves go back to the usual behaviour
  useEffect(() => {
    if (exported !== null && exported.hash !== recipesHash(pal.recipes)) {
      setExported(null);
      setLateEstimate(false);
    }
  }, [pal.recipes, exported]);

  /** an export found the finished estimate: solve with it, and record what that gives before it is applied */
  const takeFinishedEstimate = () => {
    lastRebake.current = Sets.getRebakeDone();
    // what this export is made with: what the next solve gives, recorded before it is applied
    const assigned = solveAgainRef.current(false);
    reoptRef.current('Update colours for the finished estimate');
    return assigned;
  };
  /** an export was made with these recipes, on the table in effect */
  const recordExport = (recipes: Record<number, Recipe>) => {
    setExported({
      hash: recipesHash(recipes),
      epoch: getTableEpoch(),
      corr: Corr.getVersion(),
    });
    setLateEstimate(false);
  };
  const keepExport = () => {
    // kept: the guard stays on for every later table, so no route changes these colours silently
    setLateEstimate(false);
    setExported({
      hash: recipesHash(pal.recipes),
      epoch: tableEpoch,
      corr: Corr.getVersion(),
    });
  };
  const updateForEstimate = () => {
    // the colours the notice counted: the same solve, applied
    history.commit(
      {
        ...history.state,
        pal: { ...pal, recipes: solveAgain() },
      },
      'Update colours for the new estimate',
    );
    setLateEstimate(false);
    setExported(null);
  };
  /** A re-mix once the user stops changing what `label` names (the same debounce as the corrections). */
  const reoptLater = (label: string) => {
    reoptPending.current = {
      label,
      token: history.token(),
    };
    setReoptTick((t) => t + 1);
  };
  /** After an undo or a redo stepped from the setup `from`: a re-bake belongs to the state now put back. */
  const afterStep = (from: SetupState | null) => {
    rebakeCause.current = { token: history.token(), join: false };
    restoreSetup(from);
  };
  return {
    systemChange,
    solved,
    edit,
    takeReloaded,
    afterStep,
    reoptimizeAll,
    reoptLater,
    lateColours,
    takeFinishedEstimate,
    recordExport,
    keepExport,
    updateForEstimate,
  };
}
