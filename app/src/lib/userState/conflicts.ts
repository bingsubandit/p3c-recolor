// What differs between this browser and a setup file, as two versions to look at side by side.
import type { Ring } from '../setupStatus';
import type { ImportPlan } from './file';
import type { UserState } from './schema';
import { buildUserStateFromLegacy } from './store';

export interface Version {
  name: string;
  spools?: { hex: string; name: string; ring: Ring }[];
  /** colour of a by-eye correction, linear RGB */
  lin?: [number, number, number];
  /** newest fit among the filaments */
  calibratedAt?: string;
}

export interface ConflictRow {
  id: string;
  title: string;
  mine: Version;
  file: Version;
}

function loadoutVersion(state: UserState, id: string): Version | undefined {
  const l = state.loadouts.find((x) => x.id === id);
  if (!l) return undefined;
  const fits = state.calibrations.filter((c) => !c.held);
  const dates: string[] = [];
  const spools = l.heads.flatMap((key) => {
    const f = state.filaments.find((x) => x.key === key);
    if (!f) return [];
    const own = fits.filter((c) => c.filaments.some((o) => o.key === key));
    dates.push(...own.map((c) => c.fittedAt).filter((d) => d !== 'built-in'));
    return [
      {
        hex: f.hex ?? '#808080',
        name: f.colour,
        ring: (own.length ? 'solid' : 'dashed') as Ring,
      },
    ];
  });
  const newest = dates.sort().at(-1);
  return {
    name: l.name,
    spools,
    ...(newest ? { calibratedAt: newest } : {}),
  };
}

export async function conflictRows(plan: ImportPlan): Promise<ConflictRow[]> {
  const mine = (await buildUserStateFromLegacy()).state;
  const file = plan.state;
  const versionIn = (
    state: UserState,
    c: ImportPlan['conflicts'][number],
  ): Version => {
    if (c.kind === 'calibration') {
      const at = state === file ? c.file : c.mine;
      return { name: c.name, ...(at ? { calibratedAt: at } : {}) };
    }
    if (c.kind === 'loadout')
      return loadoutVersion(state, c.id) ?? { name: c.name };
    if (c.kind === 'printer')
      return {
        name: state.printers.find((p) => p.id === c.id)?.name ?? c.name,
      };
    const lin = state.corrections?.find((x) => x.id === c.id)?.lin;
    return { name: c.name, ...(lin ? { lin } : {}) };
  };
  return plan.conflicts.map((c) => ({
    id: `${c.kind}:${c.id}`,
    title:
      c.kind === 'correction' ? 'a colour correction' : versionIn(mine, c).name,
    mine: versionIn(mine, c),
    file: versionIn(file, c),
  }));
}
