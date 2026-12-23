/**
 * Snapshot undo/redo: a linear timeline of immutable states. A step stores the state it replaced, so undo needs
 * no inverse code; states share structure with each other, so a step costs only what the edit changed. The engine
 * is synchronous and knows nothing about what a state is.
 */

export interface PastStep<S> {
  label: string;
  /** the state this step replaced */
  before: S;
}

export interface FutureStep<S> {
  label: string;
  /** the state this step produced */
  after: S;
}

/**
 * Decides which past steps survive after the steps or the present changed (oldest first in, oldest first out).
 * `present` is the state the newest step leads to, so a policy can count what the whole timeline holds.
 */
export type Retain<S> = (
  past: readonly PastStep<S>[],
  present: S,
) => readonly PastStep<S>[];

export interface HistoryOptions<S> {
  /** two states that are equal make a commit a no-op; default `Object.is` */
  equals?: (a: S, b: S) => boolean;
  /** capacity policy; default `keepLast(DEFAULT_STEP_LIMIT)` */
  retain?: Retain<S>;
}

/** Steps kept by default: a product choice (Blender keeps 32), not a memory bound. */
export const DEFAULT_STEP_LIMIT = 100;

/** Keep the newest `n` steps. */
export const keepLast =
  <S>(n: number): Retain<S> =>
  (past) =>
    past.length > n ? past.slice(past.length - n) : past;

/**
 * Keep the newest steps whose summed `cost` fits `budget`, but never fewer than one step. `cost` is the extra
 * payload a step holds beyond what its neighbours share (for example the bytes of a mesh only that state has).
 */
export const withinBudget =
  <S>(cost: (step: PastStep<S>) => number, budget: number): Retain<S> =>
  (past) => {
    let used = 0;
    let from = past.length;
    while (from > 0) {
      const c = cost(past[from - 1]);
      if (used + c > budget && from < past.length) break;
      used += c;
      from--;
    }
    return from === 0 ? past : past.slice(from);
  };

/** Opaque handle to the step that was current when it was issued. */
export interface Token {
  readonly step: number;
  /** counts undo, redo and reset: a token from before one of them belongs to a timeline position that is gone */
  readonly travel: number;
}

/** What `followUp` did with a derived update. */
export type FollowUpResult = 'joined' | 'committed' | 'dropped';

export interface Snapshot<S> {
  state: S;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

export interface History<S> {
  readonly state: S;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** label of the step undo would take back */
  readonly undoLabel: string | null;
  /** label of the step redo would bring back */
  readonly redoLabel: string | null;
  /** a stable object that changes identity whenever anything above changes */
  snapshot(): Snapshot<S>;
  subscribe(listener: () => void): () => void;

  /** One atomic step. Closes an open transaction first. No-op when `next` equals the current state. */
  commit(next: S, label: string): void;
  /** Close the open transaction: one step if the state changed, none otherwise. */
  commit(): void;

  /** Open a transaction; the changes until `commit()` are one step. An open one is committed first. */
  begin(label: string): void;
  /** Change the present state inside the open transaction; throws when none is open. */
  update(next: S): void;
  /** Drop the open transaction and restore the state it started from. */
  cancel(): void;
  readonly inTransaction: boolean;

  /** Step back; an open transaction is committed first. Returns whether anything changed. */
  undo(): boolean;
  redo(): boolean;

  /** Change the present state without a step; the stacks stay. For non-user changes that must not be undone. */
  replace(next: S): void;
  /** Install a state and forget all steps. */
  reset(state: S): void;
  /**
   * Apply a change made outside this history (another tab) to every state it holds, so that no step takes it back.
   * A step that no longer changes anything goes. Tokens stay valid.
   */
  rebase(fn: (state: S) => S): void;

  /** A handle that stays valid until a step is opened, undone, redone, cancelled or the history is reset. */
  token(): Token;
  /** Apply a late result to the present state if `token` is still valid; returns whether it applied. */
  amend(token: Token, fn: (state: S) => S): boolean;
  /**
   * Apply a derived update (an automatic re-solve after a change) that was requested at `token`. Undo, redo or a
   * reset since then drops it: it belongs to a state the user has left, and must neither apply nor land on the
   * redo stack. Otherwise, with `join` and the step still current, it becomes part of that step; in every other
   * case it is a step of its own named `label`.
   */
  followUp(
    token: Token,
    label: string,
    fn: (state: S) => S,
    join: boolean,
  ): FollowUpResult;
}

export function createHistory<S>(
  initial: S,
  opts: HistoryOptions<S> = {},
): History<S> {
  const equals = opts.equals ?? Object.is;
  const retain = opts.retain ?? keepLast<S>(DEFAULT_STEP_LIMIT);
  let present = initial;
  let past: readonly PastStep<S>[] = [];
  let future: readonly FutureStep<S>[] = [];
  let txn: { label: string; before: S } | null = null;
  let step = 0;
  let travel = 0;
  let snap: Snapshot<S> | null = null;
  const listeners = new Set<() => void>();

  const changed = () => {
    snap = null;
    for (const l of [...listeners]) l();
  };

  const dirty = () => txn !== null && !equals(txn.before, present);

  const closeTxn = () => {
    if (!txn) return;
    const t = txn;
    txn = null;
    if (!equals(t.before, present)) {
      past = retain([...past, { label: t.label, before: t.before }], present);
      future = [];
    }
  };

  const api: History<S> = {
    get state() {
      return present;
    },
    get canUndo() {
      return past.length > 0 || dirty();
    },
    get canRedo() {
      return future.length > 0;
    },
    get undoLabel() {
      return (
        (dirty() ? txn?.label : undefined) ??
        past[past.length - 1]?.label ??
        null
      );
    },
    get redoLabel() {
      return future[future.length - 1]?.label ?? null;
    },
    get inTransaction() {
      return txn !== null;
    },
    snapshot() {
      snap ??= {
        state: present,
        canUndo: api.canUndo,
        canRedo: api.canRedo,
        undoLabel: api.undoLabel,
        redoLabel: api.redoLabel,
      };
      return snap;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    commit(...args: [] | [S, string]) {
      if (args.length === 0) {
        if (!txn) return;
        closeTxn();
        changed();
        return;
      }
      closeTxn();
      const [next, label] = args;
      if (!equals(present, next)) {
        past = retain([...past, { label, before: present }], next);
        future = [];
        present = next;
        step++;
      }
      changed();
    },
    begin(label) {
      closeTxn();
      txn = { label, before: present };
      step++;
      changed();
    },
    update(next) {
      if (!txn) throw new Error('update() needs an open transaction');
      present = next;
      changed();
    },
    cancel() {
      if (!txn) return;
      present = txn.before;
      txn = null;
      step++;
      changed();
    },

    undo() {
      if (txn) {
        closeTxn();
        changed();
      }
      const s = past[past.length - 1];
      if (!s) return false;
      past = past.slice(0, -1);
      future = [...future, { label: s.label, after: present }];
      present = s.before;
      step++;
      travel++;
      changed();
      return true;
    },
    redo() {
      if (txn) {
        closeTxn();
        changed();
      }
      const s = future[future.length - 1];
      if (!s) return false;
      future = future.slice(0, -1);
      past = retain([...past, { label: s.label, before: present }], s.after);
      present = s.after;
      step++;
      travel++;
      changed();
      return true;
    },

    replace(next) {
      if (Object.is(next, present)) return;
      present = next;
      changed();
    },
    reset(state) {
      present = state;
      past = [];
      future = [];
      txn = null;
      step++;
      travel++;
      changed();
    },
    rebase(fn) {
      present = fn(present);
      if (txn) txn = { ...txn, before: fn(txn.before) };
      const undos = past.map((s) => ({ ...s, before: fn(s.before) }));
      past = undos.filter(
        (s, i) => !equals(s.before, undos[i + 1]?.before ?? present),
      );
      // newest last: the step redo takes first starts from the present, each other one from the one after it
      const redos = future.map((s) => ({ ...s, after: fn(s.after) }));
      future = redos.filter(
        (s, i) => !equals(s.after, redos[i + 1]?.after ?? present),
      );
      changed();
    },

    token: () => ({ step, travel }),
    amend(token, fn) {
      if (token.step !== step) return false;
      const next = fn(present);
      if (!Object.is(next, present)) {
        present = next;
        changed();
      }
      return true;
    },
    followUp(token, label, fn, join) {
      if (token.travel !== travel) return 'dropped';
      if (join && api.amend(token, fn)) return 'joined';
      api.commit(fn(present), label);
      return 'committed';
    },
  };
  return api;
}
