// Writes src/lib/calibration/tops/topsGeometry.json from the job layout.
//   npx tsx scripts/tops_geometry.ts ../project/research/s3b-tops/job_layout_draft.json
import { readFileSync, writeFileSync } from 'node:fs';
import {
  deriveTopsGeometry,
  type Layout,
} from '../src/lib/calibration/tops/topsGeometry';

const layout = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Layout;
writeFileSync(
  new URL('../src/lib/calibration/tops/topsGeometry.json', import.meta.url),
  JSON.stringify(deriveTopsGeometry(layout), null, 1) + '\n',
);
