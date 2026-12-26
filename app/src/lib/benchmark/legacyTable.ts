// The shipped table of the set the app started with before (BUILTIN_SET): what the benchmarks, the freeze and the
// test sets mean by "the shipped table".
import json from '../../../public/legacy/table.json';
import type { Table } from '../optimizer';

export const legacyTable = json as unknown as Table;
