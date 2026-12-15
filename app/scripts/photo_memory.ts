// Memory and time per added calibration photo in Chromium (the basis of the soft warning in lib/calibration/photoBudget.ts).
// Serves nothing itself: start `npm run preview -- --port 4390` after `npm run build`, then
//   npx tsx scripts/photo_memory.ts <photo.jpg|photo.dng> [n=10] [url=http://localhost:4390]
// Per photo k it prints: seconds from choosing the file to "normalized by" (outline found, cells read), the peak and the
// settled (after a forced GC) resident set of the renderer process in MB, and the JS heap in MB (CDP Performance).
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

const file = process.argv[2];
const n = Number(process.argv[3] ?? 10);
const url = process.argv[4] ?? 'http://localhost:4390';
const local = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({
  executablePath:
    process.env.PW_CHROMIUM_PATH ?? (existsSync(local) ? local : undefined),
  args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
});
const page = await browser.newPage();
page.setDefaultTimeout(120_000);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const rssMb = (): number => {
  // the page's renderer is the largest renderer process of this (only) browser
  const out = execSync('ps -eo rss,args --no-headers')
    .toString()
    .trim()
    .split('\n');
  const r = out
    .filter((l) => l.includes('--type=renderer'))
    .map((l) => Number(l.trim().split(/\s+/)[0]));
  return Math.max(...r) / 1024;
};
const heapMb = async (): Promise<number> => {
  const m = (await cdp.send('Performance.getMetrics')).metrics;
  return m.find((x) => x.name === 'JSHeapUsedSize')!.value / 2 ** 20;
};
await page.goto(`${url}/`);
await page
  .locator('.stage input[type=file]')
  .setInputFiles('tests/fixtures/files/painted_cube.3mf');
await page
  .locator('.ui-toolbar')
  .getByRole('button', { name: 'Calibrate' })
  .click();
const dlg = page.getByRole('dialog', { name: 'Calibrate' });
await dlg.getByRole('button', { name: /Next: take photos/ }).click();
await dlg.getByRole('button', { name: /Next: upload photos/ }).click();
await cdp.send('HeapProfiler.collectGarbage');
const base = rssMb();
console.log(
  `${file}: baseline renderer RSS ${base.toFixed(0)} MB, heap ${(await heapMb()).toFixed(0)} MB`,
);
console.log('k  seconds  peakRSS_MB  settledRSS_MB  heap_MB');
for (let k = 1; k <= n; k++) {
  if (k > 1)
    await dlg.getByRole('button', { name: /Add another photo/ }).click();
  const slot = k === 1 ? dlg : dlg.getByTestId(`card-photo-${k}`);
  let peak = 0;
  const t = setInterval(() => (peak = Math.max(peak, rssMb())), 100);
  const t0 = Date.now();
  await slot.getByLabel('Choose photo').setInputFiles(file);
  await slot.getByText(/normalized by/).waitFor();
  const sec = (Date.now() - t0) / 1000;
  clearInterval(t);
  await page.waitForTimeout(500);
  await cdp.send('HeapProfiler.collectGarbage');
  await page.waitForTimeout(300);
  const settled = rssMb();
  console.log(
    `${k}  ${sec.toFixed(1)}  ${Math.max(peak, settled).toFixed(0)}  ${settled.toFixed(0)}  ${(await heapMb()).toFixed(0)}`,
  );
}
await browser.close();
