import JSZip from 'jszip';
import { P3C_TEMPLATE } from '../src/lib/printers';
import { buildProjectSettings, planSlots } from '../src/lib/threemf/export';

/**
 * A synthetic "empty project saved from the user's printer": the P3C template resized to n filaments with a
 * different printer name and slicer version (what Bambu Studio would write for another printer).
 */
export async function syntheticTemplate(
  n: number,
  printerName: string,
  version = 'BambuStudio-02.01.00.59',
): Promise<Uint8Array> {
  const plan = planSlots([], n);
  const settings = buildProjectSettings(
    P3C_TEMPLATE,
    plan,
    undefined,
    false,
  ) as Record<string, unknown>;
  settings.printer_settings_id = printerName;
  settings.inherits = 'Bambu Lab A1 0.4 nozzle';
  const z = new JSZip();
  z.file('Metadata/project_settings.config', JSON.stringify(settings));
  z.file(
    'Metadata/slice_info.config',
    `<config><header><header_item key="X-BBL-Client-Version" value="${version.replace(/^BambuStudio-/, '')}"/></header></config>`,
  );
  z.file('Metadata/filament_settings_1.config', '{"name":"mine 1"}');
  z.file('Metadata/filament_settings_2.config', '{"name":"mine 2"}');
  z.file(
    '3D/3dmodel.model',
    `<model><metadata name="Application">${version}</metadata></model>`,
  );
  return z.generateAsync({ type: 'uint8array' });
}
