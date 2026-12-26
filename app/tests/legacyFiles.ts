// Setup file: the old built-in set's shipped files (public/legacy/), which the app fetches beside the page.
import table from '../public/legacy/table.json';
import slopes from '../public/legacy/slope_lin.json';
import top from '../public/legacy/top_lin.json';
import under from '../public/legacy/under_lin.json';
import { setLegacyShipped, type Shipped } from '../src/lib/shippedTables';

export const oldShipped = { table, top, under, slopes } as unknown as Shipped;
setLegacyShipped(oldShipped);
