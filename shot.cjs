const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto('http://localhost:4173/');
  await p.getByText('Load example').click();
  await p.waitForTimeout(6000);
  await p.screenshot({ path: '/home/claude/fs-app/out/slug_pred.png' });
  await p.getByRole('button', { name: 'Painted colors' }).click();
  await p.waitForTimeout(1000);
  await p.screenshot({ path: '/home/claude/fs-app/out/slug_paint.png' });
  const [dl] = await Promise.all([
    p.waitForEvent('download', { timeout: 20000 }),
    p.getByRole('button', { name: /export/i }).click(),
  ]);
  await dl.saveAs('/home/claude/fs-app/out/ui_export.3mf');
  console.log('dl', dl.suggestedFilename());
  console.log('errors', errs);
  await b.close();
})();
