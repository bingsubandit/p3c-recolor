import { expect, test } from '@playwright/test';
import { loadCube, oldSpools, setupReaches } from './helpers';

test.beforeEach(({ context }) => oldSpools(context));

test('a model opened before the set\u2019s table has arrived shows only mixes solved on it', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/legacy/*.json', async (route) => {
    await held;
    await route.continue();
  });
  // every set of mixes the palette shows, from the first one on
  await page.addInitScript(() => {
    const seen = new Set<string>();
    Object.assign(window, { __mixes: seen });
    new MutationObserver(() => {
      const bars = document.querySelectorAll('.palette .mixbar');
      if (bars.length)
        seen.add([...bars].map((b) => b.getAttribute('aria-label')).join('; '));
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  // the table is let through only after the model has had the time to be read and shown
  setTimeout(() => release(), 3000);
  await loadCube(page);
  await setupReaches(page, 'estimate');
  // a second solve would follow the table by the debounce of 300 ms
  await page.waitForTimeout(1000);
  const shown = await page.evaluate(
    () => (window as unknown as { __mixes: Set<string> }).__mixes.size,
  );
  expect(shown).toBe(1);
});
