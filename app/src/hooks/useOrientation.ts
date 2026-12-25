import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  loadPrepared,
  orientInWorker,
  orientNow,
  preparedOf,
  runOrient,
} from '../lib/orient/run';
import type {
  Oriented,
  OrientInput,
  Pose,
  PreparedMesh,
} from '../lib/orient/job';
import { isIdentityRot, T_IDENT } from '../lib/orientation';
import type { Process } from '../lib/printEstimate';
import type { LoadedModel } from '../lib/types';

/** What the viewer draws: the model as loaded, turned by the pose. It changes as one piece, never half. */
export interface ViewFrame {
  base: LoadedModel;
  prepared: PreparedMesh;
  /** where the mesh lies; ahead of `result` while its job runs */
  pose: Pose;
  /** the last finished orientation of this model: the colours follow it */
  result: Oriented | null;
}

/** `mixKeys` of the job, as one string (a dependency that changes only with its content). */
const keysText = (keys: Record<number, string>) => JSON.stringify(keys);

export function useOrientation(
  base: LoadedModel | null,
  rot: number[],
  process: Process,
  mixKeys: Record<number, string>,
): {
  /** the model as it lies on the bed, as of the last finished job */
  model: LoadedModel | null;
  result: Oriented | null;
  frame: ViewFrame | null;
  /** resolves when `model` and `result` match the current orientation */
  settled: () => Promise<void>;
} {
  const sync = !orientInWorker();
  const keys = base?.repeats?.length ? keysText(mixKeys) : '{}';
  const processText = JSON.stringify(process);
  const request = useMemo(
    () =>
      base
        ? {
            base,
            input: {
              positions: base.positions,
              states: base.states,
              usedExtruders: base.usedExtruders,
              rot,
              process,
              tops:
                (base.raw as { kind?: string } | undefined)?.kind !==
                'textured',
              repeats: base.repeats,
              mixKeys: JSON.parse(keys) as Record<number, string>,
            } satisfies OrientInput,
          }
        : null,
    [base, rot, processText, keys],
  );
  const now = useMemo(
    () => (sync && request ? orientNow(request.input) : null),
    [sync, request],
  );
  type Done = { request: NonNullable<typeof request>; result: Oriented };
  const [done, setDone] = useState<Done | null>(null);
  const [posed, setPosed] = useState<{ base: LoadedModel; pose: Pose } | null>(
    null,
  );
  const [prepared, setPrepared] = useState<{
    base: LoadedModel;
    value: PreparedMesh;
  } | null>(null);
  const waiting = useRef<(() => void)[]>([]);
  const current = useRef(request);
  current.current = request;
  const finished = useRef<object | null>(null);

  useEffect(() => {
    if (sync || !request) return;
    const ac = new AbortController();
    runOrient(request.input, ac.signal, (pose) =>
      setPosed({ base: request.base, pose }),
    ).then(
      (result) => {
        setDone({ request, result });
        setPosed({ base: request.base, pose: result });
      },
      (e: Error) => {
        if (e.name === 'AbortError') return;
        // the preview and the export must still agree: run the job here instead
        console.error('orientation worker failed', e);
        const result = orientNow(request.input);
        setDone({ request, result });
        setPosed({ base: request.base, pose: result });
      },
    );
    return () => ac.abort();
  }, [sync, request]);

  const known = base ? preparedOf(base.positions) : undefined;
  useEffect(() => {
    if (!base || known) return;
    let gone = false;
    void loadPrepared(base).then(
      (value) => !gone && setPrepared({ base, value }),
      (e: Error) => console.error('mesh preparation failed', e),
    );
    return () => {
      gone = true;
    };
  }, [base, known]);

  const result = sync
    ? now
    : done && base && done.request.base === base
      ? done.result
      : null;
  const model = useMemo(() => {
    if (!base) return null;
    if (!result?.positions) return base;
    return { ...base, positions: result.positions, orient: result.t };
  }, [base, result]);

  // the frame holds the last model until the next one can be drawn, so a change of model shows no blank
  const shown = useRef<ViewFrame | null>(null);
  const mesh =
    known ?? (base && prepared?.base === base ? prepared.value : undefined);
  const pose: Pose | undefined = !base
    ? undefined
    : sync
      ? (now ?? undefined)
      : posed?.base === base
        ? posed.pose
        : isIdentityRot(rot) && mesh
          ? { t: T_IDENT, bounds: mesh.bounds }
          : undefined;
  const frame = useMemo(() => {
    if (!base) return (shown.current = null);
    if (!mesh || !pose) return shown.current;
    return (shown.current = { base, prepared: mesh, pose, result });
  }, [base, mesh, pose?.t, result]);

  if (sync || (done && done.request === request)) finished.current = request;
  useEffect(() => {
    if (finished.current !== current.current) return;
    for (const resolve of waiting.current.splice(0)) resolve();
  });
  const settled = useCallback(
    () =>
      finished.current === current.current
        ? Promise.resolve()
        : new Promise<void>((resolve) => waiting.current.push(resolve)),
    [],
  );
  return { model, result, frame, settled };
}
