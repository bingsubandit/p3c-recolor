import { useCallback, useEffect, useRef, useState } from 'react';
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
import { useShallow } from './useShallow';

/** What the viewer draws of one object: the model as loaded, turned by the pose. It changes as one piece. */
export interface ViewFrame {
  /** the object of the plate (lib/scene/scene.ts) */
  id: number;
  base: LoadedModel;
  prepared: PreparedMesh;
  /** where the mesh lies; ahead of `result` while its job runs */
  pose: Pose;
  /** the last finished orientation of this model: the colours follow it */
  result: Oriented | null;
}

/** One object of the plate, as its orientation needs it. */
export interface OrientItem {
  id: number;
  base: LoadedModel;
  rot: number[];
  process: Process;
  /** the mix each extruder prints in; only read for meshes placed more than once */
  mixKeys: Record<number, string>;
}

export interface OrientedObject {
  id: number;
  /** the model as it lies on the bed, as of the last finished job */
  model: LoadedModel;
  result: Oriented | null;
}

interface Request {
  id: number;
  base: LoadedModel;
  input: OrientInput;
  /** changes exactly when the job has to be done again */
  text: string;
}

const inputOf = (i: OrientItem, keys: string): OrientInput => ({
  positions: i.base.positions,
  states: i.base.states,
  usedExtruders: i.base.usedExtruders,
  rot: i.rot,
  process: i.process,
  tops: (i.base.raw as { kind?: string } | undefined)?.kind !== 'textured',
  repeats: i.base.repeats,
  mixKeys: JSON.parse(keys) as Record<number, string>,
});

export function useOrientation(items: readonly OrientItem[]): {
  /** the objects in the order given */
  objects: OrientedObject[];
  /** what can be drawn; while nothing can, what was drawn last, so a change of model shows no blank */
  frames: readonly ViewFrame[];
  /** resolves when every object matches its current orientation */
  settled: () => Promise<void>;
} {
  const sync = !orientInWorker();
  const made = useRef(new Map<number, Request>());
  const requests = useShallow(
    items.map((i) => {
      // `mixKeys` as one string: a dependency that changes only with its content
      const keys = i.base.repeats?.length ? JSON.stringify(i.mixKeys) : '{}';
      const text = `${JSON.stringify(i.process)}|${keys}`;
      const last = made.current.get(i.id);
      if (
        last &&
        last.base === i.base &&
        last.input.rot === i.rot &&
        last.text === text
      )
        return last;
      const r = { id: i.id, base: i.base, input: inputOf(i, keys), text };
      made.current.set(i.id, r);
      return r;
    }),
  );
  const nowCache = useRef(new WeakMap<Request, Oriented>());
  const now = (r: Request): Oriented => {
    let v = nowCache.current.get(r);
    if (!v) nowCache.current.set(r, (v = orientNow(r.input)));
    return v;
  };

  type Done = { request: Request; result: Oriented };
  const [done, setDone] = useState<ReadonlyMap<number, Done>>(new Map());
  const [posed, setPosed] = useState<
    ReadonlyMap<number, { base: LoadedModel; pose: Pose }>
  >(new Map());
  const [prepared, setPrepared] = useState<
    ReadonlyMap<LoadedModel, PreparedMesh>
  >(new Map());
  const running = useRef(
    new Map<number, { request: Request; ac: AbortController }>(),
  );

  // jobs end with the component; declared before the effect that starts them, so a remount starts them again
  useEffect(() => {
    const jobs = running.current;
    return () => {
      for (const j of jobs.values()) j.ac.abort();
      jobs.clear();
    };
  }, []);
  useEffect(() => {
    if (sync) return;
    const jobs = running.current;
    for (const [id, j] of jobs)
      if (!requests.includes(j.request)) {
        j.ac.abort();
        jobs.delete(id);
      }
    for (const request of requests) {
      if (jobs.has(request.id)) continue;
      const ac = new AbortController();
      jobs.set(request.id, { request, ac });
      const pose = (p: Pose) =>
        setPosed((m) =>
          new Map(m).set(request.id, { base: request.base, pose: p }),
        );
      const finish = (result: Oriented) => {
        setDone((m) => new Map(m).set(request.id, { request, result }));
        pose(result);
      };
      runOrient(request.input, ac.signal, pose).then(finish, (e: Error) => {
        if (e.name === 'AbortError') return;
        // the preview and the export must still agree: run the job here instead
        console.error('orientation worker failed', e);
        finish(orientNow(request.input));
      });
    }
  }, [sync, requests]);

  // forget what belonged to objects that are gone (their arrays are large)
  useEffect(() => {
    const ids = new Set(requests.map((r) => r.id));
    const bases = new Set(requests.map((r) => r.base));
    for (const id of made.current.keys())
      if (!ids.has(id)) made.current.delete(id);
    for (const id of frameCache.current.keys())
      if (!ids.has(id)) frameCache.current.delete(id);
    const prune = <K, V>(keep: (k: K) => boolean) => {
      return (m: ReadonlyMap<K, V>) =>
        [...m.keys()].every(keep)
          ? m
          : new Map([...m].filter(([k]) => keep(k)));
    };
    setDone(prune((id: number) => ids.has(id)));
    setPosed(prune((id: number) => ids.has(id)));
    setPrepared(prune((b: LoadedModel) => bases.has(b)));
  }, [requests]);

  const meshOf = (base: LoadedModel) =>
    preparedOf(base.positions) ?? prepared.get(base);
  const unprepared = useShallow(
    requests.map((r) => r.base).filter((b) => !preparedOf(b.positions)),
  );
  useEffect(() => {
    let gone = false;
    for (const base of unprepared)
      void loadPrepared(base).then(
        (value) => !gone && setPrepared((m) => new Map(m).set(base, value)),
        (e: Error) => console.error('mesh preparation failed', e),
      );
    return () => {
      gone = true;
    };
  }, [unprepared]);

  const resultOf = (r: Request): Oriented | null => {
    if (sync) return now(r);
    const d = done.get(r.id);
    return d && d.request.base === r.base ? d.result : null;
  };
  const turned = useRef(new WeakMap<Oriented, LoadedModel>());
  const modelOf = (base: LoadedModel, result: Oriented | null) => {
    if (!result?.positions) return base;
    let m = turned.current.get(result);
    if (!m)
      turned.current.set(
        result,
        (m = { ...base, positions: result.positions, orient: result.t }),
      );
    return m;
  };
  const objects = requests.map((r): OrientedObject => {
    const result = resultOf(r);
    return { id: r.id, result, model: modelOf(r.base, result) };
  });

  const frameCache = useRef(new Map<number, ViewFrame>());
  const poseOf = (r: Request, mesh: PreparedMesh | undefined) => {
    if (sync) return now(r);
    const p = posed.get(r.id);
    if (p?.base === r.base) return p.pose;
    return isIdentityRot(r.input.rot) && mesh
      ? { t: T_IDENT, bounds: mesh.bounds }
      : undefined;
  };
  const ready = requests.flatMap((r, k): ViewFrame[] => {
    const mesh = meshOf(r.base);
    const pose = poseOf(r, mesh);
    if (!mesh || !pose) return [];
    const { result } = objects[k];
    const last = frameCache.current.get(r.id);
    if (
      last &&
      last.prepared === mesh &&
      last.base === r.base &&
      last.pose.t === pose.t &&
      last.result === result
    )
      return [last];
    const frame = { id: r.id, base: r.base, prepared: mesh, pose, result };
    frameCache.current.set(r.id, frame);
    return [frame];
  });
  const shown = useRef<readonly ViewFrame[]>([]);
  const drawn = useShallow(ready);
  if (!requests.length || drawn.length) shown.current = drawn;
  const frames = shown.current;

  const waiting = useRef<(() => void)[]>([]);
  const current = useRef(requests);
  current.current = requests;
  const finished = useRef<object | null>(null);
  if (sync || requests.every((r) => done.get(r.id)?.request === r))
    finished.current = requests;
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
  return { objects, frames, settled };
}
