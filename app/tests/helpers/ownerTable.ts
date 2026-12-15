// Historical tests (golden hashes, synthetic photos whose 8-bit quantisation depends on the table's values,
// optimizer thresholds, the shipped-table identity checks) were written against the owner's 2026-12-10 table.
// Since 0B-C the app's default table is the generic estimate, so these tests make the owner table their default
// table explicitly: same data, same assertions, and the owner's fit stays out of every normal path. Call it at
// the top of the test file (before any describe body reads the table); it re-pins before each test, because
// resets (switchCalibration, resetCalibration) go back to the default table, and restores the generic default
// after the file.
import { afterAll, beforeEach } from 'vitest';
import { ownerTable } from '../../src/lib/historical/ownerFit';
import { defaultTable, setDefaultTableForTests } from '../../src/lib/optimizer';

export function pinOwnerTable(): void {
  const generic = defaultTable;
  setDefaultTableForTests(ownerTable);
  beforeEach(() => setDefaultTableForTests(ownerTable));
  afterAll(() => setDefaultTableForTests(generic));
}
