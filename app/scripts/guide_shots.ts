// The pictures of Help > Getting started (public/guide/*.webp), taken from the built app:
//   npm run guide:shots
// It builds the app, serves the build and shoots a new visitor's app (default filaments, the built-in lighthouse
// and a rendered photo of the calibration card) at twice the CSS size. Sizes in components/GettingStarted.tsx are
// the CSS sizes printed at the end.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type Locator, type Page } from '@playwright/test';
import { preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}public/guide/`;
const photo = `${root}tests/fixtures/files/synth_card.png`;
const local = '/opt/pw-browsers/chromium';
const QUALITY = 0.82;

execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
const server = await preview({ root, preview: { port: 4321 } });
const url = server.resolvedUrls!.local[0];
const browser = await chromium.launch({
  executablePath:
    process.env.PW_CHROMIUM_PATH ?? (existsSync(local) ? local : undefined),
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});
const sizes: string[] = [];

/** A browser page turns the PNG into WebP, so no image library is needed. */
async function save(name: string, png: Buffer) {
  const tool = await browser.newPage();
  const { data, width, height } = await tool.evaluate(
    async ([src, q]) => {
      const img = new Image();
      img.src = src as string;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')!.drawImage(img, 0, 0);
      return {
        data: c.toDataURL('image/webp', q as number).split(',')[1],
        width: c.width / 2,
        height: c.height / 2,
      };
    },
    [`data:image/png;base64,${png.toString('base64')}`, QUALITY],
  );
  await tool.close();
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(`${out}${name}.webp`, bytes);
  sizes.push(
    `${name}: ${width} x ${height} css px, ${Math.round(bytes.length / 1024)} kB`,
  );
}

const element = async (name: string, at: Locator) =>
  save(name, await at.screenshot({ animations: 'disabled' }));

async function open(width: number, height: number) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function lighthouse(page: Page) {
  await page.getByRole('button', { name: 'Lighthouse' }).click();
  await page.locator('.palette .row').nth(7).waitFor();
  // the model is drawn and the estimate shown
  await page.getByRole('button', { name: /^Print summary:/ }).waitFor();
  await page.waitForTimeout(4000);
}

mkdirSync(out, { recursive: true });

// the start page without the link to this very page
let page = await open(1000, 800);
await page.getByRole('button', { name: /Getting started/ }).evaluate((el) => {
  (el as HTMLElement).style.display = 'none';
});
await page
  .locator('.ui-picks img')
  .last()
  .evaluate((el) => (el as HTMLImageElement).decode());
await element('open', page.locator('.ui-empty .zone'));

page = await open(900, 700);
await lighthouse(page);
await page.getByTestId('setup-chip').click();
await element('filaments', page.getByRole('dialog', { name: 'Setup' }));
await page.keyboard.press('Escape');

// The last three are taken at a phone's width, so their text stays readable there.
page = await open(390, 844);
await lighthouse(page);
// between the top bar and the dock: the Model and Print switch, the model and the colour list
await page.locator('aside.left').evaluate((el) => {
  el.scrollTop = el.querySelector<HTMLElement>('.leftscroll')!.offsetTop;
});
await save(
  'colours',
  await page.screenshot({ clip: { x: 0, y: 58, width: 390, height: 720 } }),
);

await page.getByTestId('setup-chip').click();
await page.getByTestId('setup-calibrate').click();
const cal = page.getByRole('dialog', { name: 'Calibrate' });
await cal.getByRole('button', { name: 'Next', exact: true }).click();
await cal.getByLabel('Choose photo').setInputFiles(photo);
await cal.getByTestId('card-found').waitFor({ timeout: 60_000 });
await page.waitForTimeout(500);
await element('calibrate', cal);
await cal.getByRole('button', { name: 'Close', exact: true }).click();
await page.keyboard.press('Escape');

await page.getByRole('button', { name: /^Export 3MF/ }).click();
const exp = page.getByRole('dialog', { name: 'Export 3MF' });
await exp.getByRole('button', { name: /^Download 3MF/ }).waitFor();
await element('export', exp);

await browser.close();
await server.close();
console.log(sizes.join('\n'));
