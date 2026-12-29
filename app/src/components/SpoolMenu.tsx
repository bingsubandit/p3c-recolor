import { saveFile } from '../lib/download';
import type { SetFilament } from '../lib/filaments';
import { printerShortName } from '../lib/setNotes';
import * as Sets from '../lib/sets';
import { exportFilamentText } from '../lib/userState/file';
import { shortDate } from '../lib/userState/fileStatus';
import { Icon, Menu, type MenuEntry } from '../ui';

export type SpoolSay = (
  text: string,
  o?: { error?: boolean; detail?: string; undo?: () => void },
) => void;

const day = (r: Sets.FilamentRecord): string =>
  shortDate(r.fittedAt) || 'Shipped';

/**
 * The calibrations of one filament: which one is used, using an earlier one, saving them to a file and forgetting
 * them. Nothing is shown for a filament that has none. A filament that is only used as a reference has nothing to
 * choose or save, but can be forgotten. `onDone` follows a change of what is used.
 */
export function SpoolMenu({
  filament,
  onSay,
  onDone,
}: {
  filament: SetFilament;
  onSay: SpoolSay;
  onDone: () => void;
}) {
  const all = Sets.filamentHistory(filament);
  const key = Sets.filamentKeyOf(filament);
  const reference = Sets.calibrationStatus().some(
    (s, i) =>
      s.reference && Sets.filamentKeyOf(Sets.activeSet().filaments[i]) === key,
  );
  if (!all.length && !reference) return null;
  const { name } = filament;
  const used = all.find((r) => r.inUse);
  const earlier = all.filter((r) => r !== used);
  const failed = (e: unknown) =>
    onSay(String((e as Error).message ?? e), { error: true });
  // two on one day are told apart by the time
  const when = (r: Sets.FilamentRecord) => {
    const d = day(r);
    const twice = all.filter((x) => day(x) === d).length > 1;
    const time = twice
      ? ` ${new Date(r.fittedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
      : '';
    return `${d}${time} · ${printerShortName(r.printer)}`;
  };
  const save = async () => {
    try {
      const r = await saveFile(
        `p3c_recolor_${name.replace(/[^\w-]+/g, '_')}_calibration.json`,
        await exportFilamentText(Sets.filamentKeyOf(filament)),
        'application/json',
      );
      onSay(r.note ?? `Saved ${r.filename}`);
    } catch (e) {
      if ((e as { code?: string }).code !== 'declined')
        failed(new Error('Could not save the file'));
    }
  };
  const forget = () => {
    const shared = Sets.setsSharing(filament).length > 0;
    onDone();
    Sets.forgetCalibration(filament).then(
      (entries) =>
        onSay(`${name} is an estimate again${shared ? ' in every set' : ''}.`, {
          undo: () => void Sets.undoForget(entries).catch(failed),
        }),
      failed,
    );
  };
  const items: MenuEntry[] = [
    {
      kind: 'heading',
      id: 'used',
      label: reference
        ? 'Used as reference'
        : used
          ? `In use: ${when(used)}`
          : 'None in use',
    },
    ...(earlier.length
      ? [
          { kind: 'heading' as const, id: 'earlier', label: 'Earlier' },
          ...earlier.map((r) => ({
            id: r.id,
            label: `Use ${when(r)}`,
            onSelect: () => {
              onDone();
              Sets.useCalibration(filament, r.id).then(
                () => onSay(`${name}: using ${when(r)}.`),
                failed,
              );
            },
          })),
        ]
      : []),
    { kind: 'sep', id: 'sep' },
    {
      id: 'cal-save',
      label: 'Save calibration',
      disabled: !used,
      onSelect: () => void save(),
    },
    {
      id: 'forget',
      label: 'Forget calibration',
      danger: true,
      disabled: !used && !reference,
      onSelect: forget,
    },
  ];
  return (
    <Menu label={`Calibration of ${name}`} items={items} align="end">
      Calibration
      <Icon name="chevron-down" className="flip" />
    </Menu>
  );
}
