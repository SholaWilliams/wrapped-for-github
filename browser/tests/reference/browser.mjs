import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(process.env.LOOPFOLIO_ROOT ?? '.');
const siteDir = resolve(root, 'local/loopfolio-demo/site');
const site = pathToFileURL(resolve(siteDir, 'index.html')).href;
const isolatedSite = 'http://loopfolio.test/index.html';

async function serveWithout(context, missing) {
  const files = new Set(['/index.html', '/demo.js', '/style.css', '/media/Panchang-Bold.woff2',
    '/media/Switzer-Regular.woff2', '/media/Switzer-Medium.woff2']);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://loopfolio.test') return route.abort();
    if (files.has(url.pathname) && !missing(url.pathname)) {
      return route.fulfill({ path: resolve(siteDir, '.' + url.pathname) });
    }
    return route.fulfill({ status: 404, body: 'Missing local test asset' });
  });
}
const output = process.env.LOOPFOLIO_CAPTURE_DIR;
const expected = JSON.parse(await readFile(new URL('./year-2025.json', import.meta.url), 'utf8'));
const sizes = [
  { name: 'desktop', width: 1280, height: 552 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'small-phone', width: 320, height: 568 },
];
const modes = ['original', 'fallback', 'reduced-motion', '200-percent'];
const chapters = ['The year', 'The day', 'Commits', 'Pull requests', 'Reviews', 'Releases', 'The Ensemble', 'The sleeve'];
const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
async function gotoStart(page, url = site) {
  await page.goto(url);
  await page.locator('main h1').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => true));
}
async function chapter(page, title) {
  const control = button(page, 'Go to ' + title);
  await control.click();
  assert.equal(await control.getAttribute('aria-current'), 'step', title);
}
async function openCalendar(page) {
  await button(page, 'Inspect this day').click();
  const dialog = page.getByRole('dialog', { name: 'Calendar' });
  await dialog.waitFor();
  return dialog;
}
async function snapshot(page, group, filename, fullPage = false) {
  if (!output) return;
  const dir = resolve(output, group);
  await mkdir(dir, { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
    const animations = document.getAnimations().filter(
      animation => animation.effect?.getTiming().iterations !== Infinity,
    );
    await Promise.allSettled(animations.map(animation => animation.finished));
  });
  const bytes = await page.screenshot({ fullPage });
  await writeFile(resolve(dir, filename + '.png'), bytes, { flag: 'wx' });
}

async function checkFacts(page) {
  await gotoStart(page);
  assert.equal(await page.locator('.strip .mono').innerText(), '365 DAYS');
  assert.equal(await page.locator('.heat > span').count(), expected.days);
  await button(page, 'Explore year').click();
  const annual = await page.locator('main p').innerText();
  const annualContributions = process.env.LOOPFOLIO_WRONG_COUNT === '1'
    ? expected.contributions + 1 : expected.contributions;
  assert.equal(annual.split('\n')[0], annualContributions.toLocaleString('en-US') +
    ' GitHub contributions.', 'rendered native contributions');
  assert.match(annual, new RegExp(expected.activeDays + ' active days'));
  await chapter(page, 'The day');
  const dialog = await openCalendar(page);
  const november12 = button(dialog, '12 November, 46 contributions');
  assert.equal(await november12.getAttribute('aria-pressed'), 'true');
  for (const [date, key] of [[12, 'november12'], [13, 'november13']]) {
    const { contributions, records, totalRecords } = expected[key];
    const cell = button(dialog, date + ' November, ' + contributions + ' contributions');
    await cell.click();
    assert.equal(await cell.getAttribute('aria-pressed'), 'true');
    assert.equal(await dialog.locator('.month > b').innerText(), contributions + ' GitHub contributions');
    assert.equal(await dialog.getByRole('heading', { name: totalRecords + ' project records' }).count(), 1);
    assert.equal(await dialog.locator('.inside > p').first().innerText(),
      records.map((count, i) => count + ' ' + expected.kinds[i]).join(' \u00b7 '));
  }
  await button(dialog, 'Go to 12 November').click();
  assert.equal(await november12.getAttribute('aria-pressed'), 'true');

  for (let month = 10; month > 0; month--) await button(dialog, 'Previous month').click();
  const daily = [];
  for (const [index, name] of monthNames.entries()) {
    assert.equal(await dialog.locator('.month .mono').innerText(), name.toUpperCase() + ' / 2025');
    const labels = await dialog.locator('.month .grid button').evaluateAll(cells =>
      cells.map(cell => cell.getAttribute('aria-label')));
    const counts = labels.map((label, day) => {
      const match = /^(\d+) (\w+), (\d+) contributions$/.exec(label);
      assert.ok(match, label);
      assert.deepEqual([Number(match[1]), match[2]], [day + 1, name]);
      return Number(match[3]);
    });
    assert.equal(counts.length, new Date(Date.UTC(2025, index + 1, 0)).getUTCDate());
    assert.equal(counts.reduce((sum, count) => sum + count, 0), expected.months[index], name);
    daily.push(...counts);
    if (index < 11) await button(dialog, 'Next month').click();
  }
  assert.equal(daily.length, expected.days);
  assert.equal(daily.filter(Boolean).length, expected.activeDays);
  assert.equal(daily.reduce((sum, count) => sum + count, 0), expected.contributions);

  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), false);
  const focus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
  console.log('Calendar Escape focus:', focus);
  for (const [i, kind] of expected.kinds.entries()) {
    await chapter(page, chapters[i + 2]);
    assert.equal(await page.locator('main h1').innerText(), String(expected.annualTotals[i]));
    assert.equal(await page.locator('main h2').innerText(), kind);
    assert.match(await page.locator('main p').innerText(), new RegExp('on ' + expected.annualDates[i] + ' dates'));
  }
  console.log('F01 browser: 365 dates, 1,455 contributions, 214 active dates, 12 monthly sums, both days and four annual kinds.');
}

async function layout(page, zoomed) {
  return page.evaluate(zoomed => {
    const problems = [];
    const box = el => el.getBoundingClientRect();
    const dock = box(document.querySelector('.transport'));
    const copy = document.querySelector('.copy');
    const visual = document.querySelector('.visual');
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width + 1) problems.push('horizontal page overflow');
    for (const [index, mark] of document.querySelectorAll('.progress button').entries()) {
      const bounds = box(mark);
      const top = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      if (!mark.contains(top)) problems.push('covered chapter mark ' + (index + 1) + ': ' + (top?.closest('button')?.ariaLabel ?? top?.className));
    }
    const controls = document.querySelectorAll('header button, .edge, .copy button, .transport button, .scrub input');
    for (const el of [...copy.querySelectorAll('h1, h2, p, .mono'), ...controls]) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const bounds = box(el);
      if (bounds.left < -1 || bounds.right > width + 1) problems.push('outside width: ' + (el.ariaLabel ?? el.innerText));
      if (!zoomed && bounds.bottom > innerHeight + 1) problems.push('below viewport: ' + (el.ariaLabel ?? el.innerText));
      if (!zoomed && copy.contains(el) && bounds.bottom > dock.top + 1) problems.push('player overlaps chapter text or action');
      if (bounds.width < 1) problems.push('zero-width control: ' + el.ariaLabel);
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) problems.push('content exceeds its box: ' + el.innerText);
    }
    for (const el of [...copy.children, ...visual.querySelectorAll('svg:not(button svg), .month')]) {
      if (getComputedStyle(el).display === 'none') continue;
      if (!zoomed && box(el).bottom > dock.top + 1 && !el.closest('.ensemble') && !el.closest('.turntable'))
        problems.push('chapter content reaches the player');
    }
    if (!zoomed && dock.bottom > innerHeight + 1) problems.push('player below viewport');
    return [...new Set(problems)];
  }, zoomed);
}

async function checkLayout(browser, size, mode, findings) {
  const zoomed = mode === '200-percent';
  const options = {
    viewport: { width: size.width, height: size.height },
    hasTouch: size.name !== 'desktop',
    reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference',
  };
  const context = zoomed
    ? await chromium.launchPersistentContext('', {
        ...options,
        channel: 'chromium',
        executablePath: process.env.LOOPFOLIO_CHROME,
      })
    : await browser.newContext(options);
  try {
    if (mode === 'fallback') await serveWithout(context, path => path.endsWith('.woff2'));
    const page = context.pages()[0] ?? await context.newPage();
    if (zoomed) {
      await page.goto('chrome://settings/appearance');
      const control = page.getByRole('combobox', { name: 'Page zoom' });
      await control.selectOption({ label: '200%' });
      assert.equal((await control.locator('option:checked').innerText()).trim(), '200%');
    }
    await gotoStart(page, mode === 'fallback' ? isolatedSite : site);
    if (zoomed) {
      const viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
      assert.deepEqual(viewport, [size.width / 2, size.height / 2, 2], size.name + ' actual browser zoom');
      console.log('Chrome page zoom: 200% /', size.name, viewport);
    }
    await page.getByRole('button', { name: /^Play story/ }).waitFor({ timeout: 5000 });
    const fonts = await page.evaluate(() => [...document.fonts].map(font => [font.family, font.status]));
    assert.equal(fonts.find(([family]) => family === 'Panchang')?.[1],
      mode === 'fallback' ? 'error' : 'loaded', size.name + ' ' + mode + ' display font');
    assert.ok(fonts.filter(([family]) => family === 'Switzer')
      .some(([, status]) => status === (mode === 'fallback' ? 'error' : 'loaded')));
    const frozenPair = mode === 'original' && size.name !== 'small-phone';
    if (frozenPair) await snapshot(page, 'pairs', size.name + '-home', true);
    await button(page, 'Explore year').click();
    const group = 'matrix/' + mode + '/' + size.name;
    for (const [index, name] of chapters.entries()) {
      if (zoomed) {
        if (index > 0) await page.keyboard.press('ArrowRight');
        assert.equal(await button(page, 'Go to ' + name).getAttribute('aria-current'), 'step');
      } else {
        await chapter(page, name);
      }
      await page.evaluate(() => document.fonts.ready.then(() => window.scrollTo(0, 0)));
      const problems = await layout(page, zoomed);
      if (problems.length) findings.push({ size: size.name, mode, chapter: index + 1, problems });
      await snapshot(page, group, 'chapter-' + (index + 1));
      if (zoomed && output) {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await snapshot(page, group, 'chapter-' + (index + 1) + '-player');
      }
      if (frozenPair && index === 2) await snapshot(page, 'pairs', size.name + '-03');
      if (frozenPair && index === 7) await snapshot(page, 'pairs', size.name + '-sleeve');
      if (mode === 'original' && index === 1) {
        const shown = await page.locator('.visual .grid button:visible').count();
        assert.equal(shown, size.name === 'small-phone' ? 7 : 30);
        const dialog = await openCalendar(page);
        assert.equal(await dialog.locator('.month .grid button:visible').count(), 30);
        if (frozenPair) await snapshot(page, 'pairs', size.name + '-calendar-dialog');
        await page.keyboard.press('Escape');
      }
    }
    if (zoomed) {
      // Real pointer taps. Playwright fails the click if another control covers the mark.
      for (const [index, name] of chapters.entries()) {
        await button(page, 'Go to ' + name).click({ timeout: 3000 });
        assert.equal(await button(page, 'Go to ' + name).getAttribute('aria-current'), 'step', size.name + ' tap mark ' + (index + 1));
      }
    }
    console.log('V01 rendered:', size.name, mode);
  } finally {
    await context.close();
  }
}

async function checkSilentPath(browser) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  try {
    await serveWithout(context, path => path.endsWith('.mp3'));
    const page = await context.newPage();
    await gotoStart(page, isolatedSite);
    await button(page, 'Play story 0:38').click();
    await page.locator('.track').filter({ hasText: 'Silent playback' }).waitFor({ timeout: 8000 });
    await button(page, 'Playback settings').click();
    const dialog = page.getByRole('dialog', { name: 'Soundtrack' });
    await dialog.getByText('Audio is unavailable. You can play the story in silence.').waitFor();
    await button(dialog, 'Pause').click();
    await page.keyboard.press('Escape');
    await chapter(page, 'The sleeve');
    await button(page, 'Preview poster').click();
    await page.getByRole('link', { name: 'Save PNG' }).waitFor();
    const poster = await page.getByRole('img', { name: /^Sample 2025 sleeve/ }).evaluate(image =>
      image.decode().then(() => [image.naturalWidth, image.naturalHeight]));
    assert.deepEqual(poster, [1080, 1350]);
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('link', { name: 'Save PNG' }).click(),
    ]);
    assert.equal(download.suggestedFilename(), 'loopfolio-2025.png');
    assert.equal(await download.failure(), null);
    await download.delete();
    console.log('Missing audio: silent playback, manual navigation, poster preview and local download passed.');
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({
  executablePath: process.env.LOOPFOLIO_CHROME,
});
try {
  console.log('Browser:', browser.version());
  const context = await browser.newContext({ viewport: { width: 1280, height: 552 } });
  await checkFacts(await context.newPage());
  await context.close();
  if (process.env.LOOPFOLIO_FACTS_ONLY !== '1') {
    await checkSilentPath(browser);
    const findings = [];
    for (const size of sizes) {
      for (const mode of modes) await checkLayout(browser, size, mode, findings);
    }
    if (output) await writeFile(resolve(output, 'layout-findings.json'), JSON.stringify(findings, null, 2));
    assert.deepEqual(findings, [], 'V01 layout findings');
  }
} finally {
  await browser.close();
}

