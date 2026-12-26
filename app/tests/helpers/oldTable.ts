// For the sims, benchmarks and tests that are about the old built-in spools (BUILTIN_SET): their shipped table is
// the optimizer's default one.
import { setDefaultTableForTests } from '../../src/lib/optimizer';
import { oldShipped } from '../legacyFiles';

setDefaultTableForTests(oldShipped.table);
