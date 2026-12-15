import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(process.env.LOOPFOLIO_ROOT ?? '.');
const site = pathToFileURL(resolve(root, 'local/loopfolio-demo/site/index.html')).href;
const captures = process.env.LOOPFOLIO_CAPTURE_DIR;
const exactButton = (scope, name) => scope.getByRole('button', { name, exact: true });

async function inspect(dialog) {
  return dialog.evaluate(element => {
    element.scrollTo(0, 0);
    const overlaps = [];
    const buttons = [...element.querySelectorAll('.grid button')];
    for (let index = 1; index < buttons.length; index++) {
      const previous = buttons[index - 1];
      const current = buttons[index];
      if (Math.abs(previous.getBoundingClientRect().top - current.getBoundingClientRect().top) > 1) continue;
      const range = document.createRange();
      range.selectNodeContents(previous);
      const right = range.getBoundingClientRect().right;
      range.selectNodeContents(current);
      if (right > range.getBoundingClientRect().left + 0.5) {
        overlaps.push(previous.textContent + '/' + current.textContent);
      }
    }
    const frame = element.getBoundingClientRect();
    const close = element.querySelector('button[aria-label="Close"]').getBoundingClientRect();
    return {
      overlaps,
      horizontalOverflow: element.scrollWidth - element.clientWidth,
      closeFits: close.left >= frame.left && close.right <= frame.right,
    };
  });
}

for (const [width, height] of [[320, 568], [390, 844]]) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: process.env.LOOPFOLIO_CHROME,
    viewport: { width, height },
    hasTouch: true,
  });
  try {
    const page = context.pages()[0];
    await page.goto('chrome://settings/appearance');
    await page.getByRole('combobox', { name: 'Page zoom' }).selectOption({ label: '200%' });
    await page.goto(site);
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
      [width / 2, height / 2, 2]);
    await exactButton(page, 'Explore year').tap();
    await exactButton(page, 'Go to The day').tap();
    assert.equal(await page.locator('.visual .grid button:visible').count(), 7);
    await exactButton(page, 'Inspect this day').tap();
    const dialog = page.getByRole('dialog', { name: 'Calendar' });
    await dialog.waitFor();
    assert.equal(await dialog.locator('.grid button:visible').count(), 30);
    const layout = await inspect(dialog);
    if (captures) {
      await mkdir(captures, { recursive: true });
      await page.screenshot({ path: resolve(captures, width + '-calendar-open.png') });
    }
    assert.deepEqual(layout, { overlaps: [], horizontalOverflow: 0, closeFits: true },
      'Calendar date labels and Close at ' + width + ' x ' + height + ', 200%');

    const november12 = exactButton(dialog, '12 November, 46 contributions');
    const november13 = exactButton(dialog, '13 November, 0 contributions');
    assert.equal(await november12.getAttribute('aria-pressed'), 'true');
    await november13.tap();
    assert.equal(await november13.getAttribute('aria-pressed'), 'true');
    await dialog.getByRole('heading', { name: '0 project records', exact: true }).waitFor();
    if (captures) {
      await page.screenshot({ path: resolve(captures, width + '-calendar-zero.png') });
    }
    await exactButton(dialog, 'Go to 12 November').tap();
    await dialog.getByRole('heading', { name: '32 project records', exact: true }).waitFor();
    await exactButton(dialog, 'Previous month').tap();
    assert.equal(await dialog.locator('.grid button:visible').count(), 31);
    await exactButton(dialog, 'Next month').tap();
    assert.equal(await dialog.locator('.grid button:visible').count(), 30);
    await exactButton(dialog, 'Close').tap();
    assert.equal(await dialog.isVisible(), false);
    console.log(width + ' x ' + height + ' at 200%: all dates fit, zero day and return work, month navigation and Close pass.');
  } finally {
    await context.close();
  }
}
