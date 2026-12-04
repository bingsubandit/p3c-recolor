// Bed parameters of a printer, read from the catalogue (docs/printer-catalogue.md). A profile without a
// catalogue model (an uploaded project template) keeps the P3C bed, as before the catalogue existed.
import {
  findPrinterModel,
  usableSize,
  type Box,
  type PrinterModel,
} from './catalogue';

export const DEFAULT_MODEL_ID = 'bambu-p3c';

export interface BedParams {
  /** catalogue model the numbers come from */
  model: PrinterModel;
  /** whole bed, [x0, y0, x1, y1] */
  bbox: Box;
  /** largest box avoiding the exclude areas and inside every extruder area */
  usable: Box;
  excludeAreas: Box[];
  /** centre of the usable box, mm */
  center: [number, number];
  /** usable width and depth, mm */
  size: [number, number];
}

export function bedOf(profile?: { modelId?: string }): BedParams {
  const model =
    findPrinterModel(profile?.modelId ?? DEFAULT_MODEL_ID) ??
    findPrinterModel(DEFAULT_MODEL_ID)!;
  const [x0, y0, x1, y1] = model.bed.usableBox;
  return {
    model,
    bbox: model.bed.bbox,
    usable: model.bed.usableBox,
    excludeAreas: model.bed.excludeAreas,
    center: [(x0 + x1) / 2, (y0 + y1) / 2],
    size: usableSize(model),
  };
}
