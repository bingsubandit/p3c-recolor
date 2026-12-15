/**
 * The historical owner fit (2026-12-10 joint fit): model_cone.json and the baked recipes.json. NOT part of the
 * app bundle: no file under src/ other than tests may import this module (tools/check_no_project_imports.sh is
 * the model; the bundle check is in tests/unit/bundleOwnerFit.test.ts). Tests and benchmarks that ask for the
 * owner's fit explicitly import it from here. The user-facing way to use it is the calibration file
 * project/calibrations/owner-p3c-2026-12-10.json (docs/generic-optics.md).
 */
import modelJson from './model_cone.json';
import tableJson from './recipes.json';
import {
  modelFromJson,
  type Model,
  type ModelJson,
} from '../../../src/lib/lightmodel/model';
import type { Table } from '../../../src/lib/optimizer';

/** The owner-fitted CMYKW model (model_cone.json: rback 0.9349, ri 0.6, ...). */
export const builtinModel = (): Model => modelFromJson(modelJson as ModelJson);
export const defaultModel: Model = builtinModel();
/** The owner-fitted CMYKW table (recipes.json). */
export const ownerTable = tableJson as unknown as Table;
