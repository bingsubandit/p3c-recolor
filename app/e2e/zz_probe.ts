import type { Page } from '@playwright/test';

/** temporary: log focus, input and search-field mount events in the page */
export const probe = (page: Page) =>
  page.addInitScript(() => {
    const log: string[] = [];
    (window as unknown as { __log: string[] }).__log = log;
    let n = 0;
    const ids = new WeakMap<Node, number>();
    const d = (t: EventTarget | null) => {
      if (!(t instanceof HTMLElement)) return String(t);
      if (!ids.has(t)) ids.set(t, ++n);
      return `#${ids.get(t)} ${t.tagName}[${t.getAttribute('aria-label') ?? t.className}]${t instanceof HTMLInputElement ? `="${t.value}"` : ''}`;
    };
    const add = (s: string) => log.push(`${performance.now().toFixed(0)} ${s}`);
    for (const e of [
      'focusin',
      'focusout',
      'input',
      'beforeinput',
      'change',
      'keydown',
      'click',
      'select',
    ])
      document.addEventListener(e, (ev) => add(`${e} ${d(ev.target)}`), true);
    new MutationObserver((ms) => {
      for (const m of ms)
        for (const [k, l] of [
          ['+', m.addedNodes],
          ['-', m.removedNodes],
        ] as const)
          for (const x of l)
            if (x instanceof HTMLElement) {
              const s = x.matches('input[type=search]')
                ? x
                : x.querySelector('input[type=search]');
              if (s) add(`${k} ${d(s)} in ${d(x)}`);
              if (x.matches('.overlay,.ui-dialog'))
                add(`${k} ${d(x.querySelector('[role$=dialog]') ?? x)}`);
            }
    }).observe(document, { childList: true, subtree: true });
  });

export async function dump(page: Page, run: () => Promise<void>) {
  try {
    await run();
  } catch (e) {
    const s = await page.evaluate(() => {
      const w = window as unknown as { __log: string[] };
      const i = document.querySelector(
        'input[type=search]',
      ) as HTMLInputElement | null;
      return [
        ...w.__log.slice(-60),
        `value=${i?.value} active=${document.activeElement?.outerHTML.slice(0, 120)}`,
      ].join('\n');
    });
    console.log('PROBE\n' + s);
    throw e;
  }
}
