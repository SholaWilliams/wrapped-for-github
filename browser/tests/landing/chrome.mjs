// Loopfolio B02: V01 for the public entrance in real Chrome, against a temporary production build served on 127.0.0.1.
// Not part of `node --test`: it needs Chrome and a Playwright install that is not a project dependency.
//   LOOPFOLIO_CHROME=<chrome.exe>  LOOPFOLIO_PLAYWRIGHT=<folder that holds node_modules/playwright>
//   LOOPFOLIO_CAPTURE_DIR=<new folder>   (optional: saves screenshots)
//   LOOPFOLIO_ONLY=layout|flows|zoom     (optional: run one part)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const playwrightRoot = process.env.LOOPFOLIO_PLAYWRIGHT;
const chromePath = process.env.LOOPFOLIO_CHROME;
if (!playwrightRoot || !chromePath) { console.error('Set LOOPFOLIO_PLAYWRIGHT and LOOPFOLIO_CHROME.'); process.exit(2); }
const { chromium } = await import(pathToFileURL(resolve(playwrightRoot, 'node_modules/playwright/index.mjs')).href);
const captureDir = process.env.LOOPFOLIO_CAPTURE_DIR;
const only = process.env.LOOPFOLIO_ONLY;
const suites = ['layout', 'flows', 'zoom'];
if (only && !suites.includes(only)) { console.error('LOOPFOLIO_ONLY must be one of: ' + suites.join(', ')); process.exit(2); }
if (captureDir) mkdirSync(captureDir, { recursive: true });
const here = import.meta.dirname;
const fontDir = resolve(here, '../../../web/public/fonts');

// ---- A temporary production build, and a loopback server this script owns --------------------------------------------
const out = mkdtempSync(join(tmpdir(), 'loopfolio-b02-'));
await build({ configFile: resolve(here, '../../vite.config.ts'), logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
let serveFonts = true;
const requests = [];
const server = createServer((request, response) => {
  const url = request.url.split('?')[0];
  requests.push(url);
  const send = (status, body, type = 'text/plain') => { response.writeHead(status, { 'content-type': type }); response.end(body); };
  if (url === '/favicon.ico') return send(204, '');
  if (url.startsWith('/fonts/')) {
    const file = join(fontDir, url.slice('/fonts/'.length));
    return serveFonts && existsSync(file) ? send(200, readFileSync(file), 'font/woff2') : send(404, '');
  }
  const file = join(out, url === '/' ? 'index.html' : url);
  if (existsSync(file) && extname(url)) return send(200, readFileSync(file), types[extname(url)] ?? 'application/octet-stream');
  return send(200, readFileSync(join(out, 'index.html')), 'text/html');
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

const failures = [];
/** Every request any page made to somewhere other than this origin. It must stay empty. */
const external = [];
const consoleErrors = [];
const watch = context => {
  context.on('request', request => { const url = request.url(); if (!url.startsWith(origin) && !url.startsWith('about:') && !url.startsWith('data:') && !url.startsWith('chrome://')) external.push(url); });
};
const note = (label, ok, detail = '') => { if (!ok) failures.push(label + (detail ? ': ' + detail : '')); };
const sizes = [
  { name: 'desktop-1280x552', width: 1280, height: 552, touch: false },
  { name: 'phone-390x844', width: 390, height: 844, touch: true },
  { name: 'small-phone-320x568', width: 320, height: 568, touch: true }
];
const pages = {
  home: { path: '/', heading: 'Your year in code. Press play.', title: 'loopfolio · Your year in code' },
  method: { path: '/how-it-works', heading: 'A year in three acts.', title: 'How it works · loopfolio' },
  privacy: { path: '/privacy', heading: 'Where your data goes.', title: 'Privacy · loopfolio' },
  demo: { path: '/demo', heading: 'One day stood out.', title: 'Sample · loopfolio' },
  soundtrack: { path: '/soundtrack', heading: 'Soundtrack', title: 'Soundtrack · loopfolio' }
};
const publicPaths = Object.values(pages).map(p => p.path);

// ---- Checks that run inside the page -------------------------------------------------------------------------------
const layoutProblems = zoomed => {
  const problems = [];
  const vw = innerWidth;
  const label = el => (el.getAttribute('aria-label') || el.innerText || el.tagName).trim().slice(0, 40);
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const modal = document.querySelector('dialog[open]');
  const open = el => modal ? modal.contains(el) : !el.closest('dialog');
  const controls = [...document.querySelectorAll('a, button, input')].filter(el => shown(el) && open(el) && !el.classList.contains('skip'));
  if (document.documentElement.scrollWidth > vw + 1) problems.push(`horizontal overflow: ${document.documentElement.scrollWidth} > ${vw}`);
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    const scroller = el.closest('.month-scroll');
    // At zoom a data grid may scroll inside its own box; at ordinary sizes every cell must fit.
    const inScroller = zoomed && scroller && scroller.scrollWidth > scroller.clientWidth + 1;
    if (r.left < -1 || (!inScroller && r.right > vw + 1)) problems.push('control outside the viewport: ' + label(el));
    const minWidth = el.matches('.month-grid button') ? 32 : 43;
    if (el.tagName !== 'INPUT' && (r.height < 43 || r.width < minWidth) && !el.matches('.wordmark span')) problems.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${label(el)}`);
  }
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
    const a = controls[i], b = controls[j];
    if (a.contains(b) || b.contains(a)) continue;
    const r = a.getBoundingClientRect(), s = b.getBoundingClientRect();
    const w = Math.min(r.right, s.right) - Math.max(r.left, s.left), h = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top);
    if (w > 2 && h > 2) problems.push(`overlap: ${label(a)} / ${label(b)}`);
  }
  for (const el of document.querySelectorAll('h1, h2, h3, p, strong, b, dt, dd, figcaption, .mono, .text-link, .pill, .cell')) {
    if (!shown(el) || !open(el) || el.classList.contains('sr-only') || el.closest('[aria-hidden="true"]')) continue;
    if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible') problems.push('clipped text: ' + label(el));
    const r = el.getBoundingClientRect();
    const scrollable = zoomed && el.closest('.month-scroll');
    if (r.right > vw + 1 && !scrollable) problems.push('text beyond the viewport: ' + label(el));
  }
  if (modal && modal.scrollWidth > modal.clientWidth + 1) problems.push(`the open dialog scrolls sideways (${modal.scrollWidth} > ${modal.clientWidth})`);
  const header = document.querySelector('header'), main = document.querySelector('main');
  if (header && main && header.getBoundingClientRect().bottom > main.getBoundingClientRect().top + 1) problems.push('header overlaps the page');
  return [...new Set(problems)];
};

const artworkProblems = () => {
  const problems = [];
  const box = sel => document.querySelector(sel)?.getBoundingClientRect();
  const bg = sel => getComputedStyle(document.querySelector(sel)).backgroundColor;
  const path = location.pathname;
  if (path === '/') {
    const cover = box('.record-cover'), disc = box('.record-disc'), spiral = box('.record-cover .spiral');
    if (!cover || cover.width < 150 || cover.height < 150) problems.push('sleeve cover is not visibly sized');
    if (!disc || disc.width < 150) problems.push('vinyl disc is not visibly sized');
    if (!spiral || spiral.width < 60) problems.push('spiral artwork is not visibly sized');
    if (bg('.record-cover') !== 'rgb(255, 100, 40)') problems.push('sleeve colour: ' + bg('.record-cover'));
    if (!getComputedStyle(document.querySelector('.record-disc')).backgroundImage.includes('conic-gradient')) problems.push('vinyl disc has no grooves');
    const squares = document.querySelectorAll('.heat span');
    if (squares.length !== 365) problems.push('calendar strip squares: ' + squares.length);
    const colours = new Set([...squares].map(s => getComputedStyle(s).backgroundColor));
    if (colours.size < 4) problems.push('calendar strip levels: ' + colours.size);
  }
  if (path === '/how-it-works') {
    const bars = [...document.querySelectorAll('.chart-bars .bar')];
    if (bars.length !== 12) problems.push('chart bars: ' + bars.length);
    const peak = document.querySelector('.chart-bars .bar.peak');
    if (!peak || !peak.textContent.includes('195')) problems.push('peak bar: ' + (peak?.textContent ?? 'missing'));
    if (getComputedStyle(peak.querySelector('.bar-fill')).backgroundColor !== 'rgb(255, 100, 40)') problems.push('peak bar is not orange');
    const heights = bars.map(b => b.querySelector('.bar-fill').getBoundingClientRect().height);
    if (heights[10] < Math.max(...heights) - 0.5) problems.push('peak bar is not the tallest: ' + heights.map(h => h.toFixed(1)).join(','));
    const labels = [...document.querySelectorAll('.bar-months span, .bar-value')];
    if (labels.some(el => el.scrollWidth > el.clientWidth + 1)) problems.push('a chart label is wider than its column');
    if (bars.some(bar => bar.querySelector('.bar-fill').getBoundingClientRect().height < 5)) problems.push('a chart bar has no visible height');
    if (bg('.chart-panel') !== 'rgb(206, 243, 86)') problems.push('chart panel colour: ' + bg('.chart-panel'));
    if (document.querySelector('.chart-month')?.textContent !== 'November') problems.push('chart month: ' + document.querySelector('.chart-month')?.textContent);
    if (document.querySelector('.chart-caption')?.textContent !== '195 contributions in one month.') problems.push('chart caption: ' + document.querySelector('.chart-caption')?.textContent);
  }
  if (path === '/privacy') {
    if (document.querySelectorAll('.privacy-points li').length !== 4) problems.push('privacy points count');
    if (bg('.flow-band') !== 'rgb(206, 243, 86)') problems.push('flow band colour: ' + bg('.flow-band'));
    const flow = document.querySelector('.flow-band').innerText.toLowerCase();
    if (!flow.includes('github') || !flow.includes('this browser')) problems.push('flow band text: ' + flow);
  }
  if (path === '/demo') {
    if (document.querySelectorAll('.month-grid button').length !== 30) problems.push('sample month cells');
    if (bg('.sample-art') !== 'rgb(148, 182, 255)') problems.push('sample panel colour: ' + bg('.sample-art'));
    if (document.querySelectorAll('.month-grid [aria-pressed="true"]').length !== 1) problems.push('selected day is not marked once');
  }
  return problems;
};

const cleanProblems = (paths = PATH_OK) => {
  const problems = [];
  const visibleText = document.body.innerText;
  if (/Connect GitHub|Create my story|Try my own year|Sign in with|\bLog in\b/i.test(visibleText)) problems.push('an unavailable connection action is visible');
  for (const el of document.querySelectorAll('a[href]')) {
    const href = el.getAttribute('href');
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) problems.push('external link: ' + href);
    else if (!paths.includes(url.pathname.replace(/(.)\/$/, '$1'))) problems.push('unknown link target: ' + href);
  }
  if (document.querySelector('form, input:not([type="range"]):not([type="checkbox"]):not([type="radio"])')) problems.push('a form control suggests sign-in');
  if (localStorage.length || sessionStorage.length || document.cookie) problems.push('browser storage is not empty');
  if (Array.from(performance.getEntriesByType('resource')).some(e => !e.name.startsWith(location.origin) && !e.name.startsWith('data:'))) problems.push('a resource was loaded off-origin');
  return problems;
};
const PATH_OK = [...publicPaths, '/app'];

async function capture(page, name) { if (captureDir) await page.screenshot({ path: join(captureDir, name + '.png') }); }
async function captureViewport(page, name) {
  if (!captureDir) return;
  const session = await page.context().newCDPSession(page);
  try {
    const { data } = await session.send('Page.captureScreenshot', { captureBeyondViewport: false });
    writeFileSync(join(captureDir, name + '.png'), Buffer.from(data, 'base64'));
  } finally { await session.detach(); }
}
const state = page => page.evaluate(() => ({ path: location.pathname, title: document.title, h1: document.querySelector('h1')?.textContent ?? null,
  dialog: document.querySelector('dialog[open]')?.className ?? null,
  active: document.activeElement?.getAttribute('data-heading') !== null ? 'heading' : (document.activeElement?.getAttribute('aria-label') || document.activeElement?.innerText || document.activeElement?.tagName || '').trim().slice(0, 50),
  nav: performance.getEntriesByType('navigation').length }));

async function openPage(page, path, heading) {
  await page.goto(origin + path);
  await page.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor({ timeout: 8000 });
}
async function openHomeDialog(page, which = 'strip') {
  if (which === 'strip') await page.locator('.strip-button').click();
  else await page.locator('.public-home .text-link').click();
  await page.locator('dialog.calendar[open]').waitFor();
}

// ---- V01: the layout and artwork matrix ----------------------------------------------------------------------------
async function layoutMatrix(browser) {
  for (const size of sizes) for (const mode of ['fonts', 'fallback', 'reduced-motion']) {
    serveFonts = mode !== 'fallback';
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch,
      reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference' });
    watch(context);
    const page = await context.newPage();
    if (mode !== 'fallback') page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    page.on('pageerror', error => consoleErrors.push(String(error)));
    const tag = `${size.name}/${mode}`;
    try {
      const states = [
        ['home', async () => { await openPage(page, '/', pages.home.heading); }],
        ['home-calendar', async () => { await openPage(page, '/', pages.home.heading); await openHomeDialog(page, 'strip'); }],
        ['method', async () => { await openPage(page, '/how-it-works', pages.method.heading); }],
        ['privacy', async () => { await openPage(page, '/privacy', pages.privacy.heading); }],
        ['demo', async () => { await openPage(page, '/demo', pages.demo.heading); }]
      ];
      if (size.touch) states.push(['menu', async () => { await openPage(page, '/', pages.home.heading); await page.getByRole('button', { name: 'Menu' }).click(); await page.locator('dialog.menu[open]').waitFor(); }]);
      for (const [name, setup] of states) {
        await setup();
        await page.evaluate(() => document.fonts.ready);
        const problems = await page.evaluate(layoutProblems, false);
        note(`V01 ${tag} ${name} layout`, problems.length === 0, problems.join('; '));
        if (name !== 'menu') {
          const art = await page.evaluate(artworkProblems);
          note(`V01 ${tag} ${name} artwork`, art.length === 0, art.join('; '));
          const clean = await page.evaluate(cleanProblems, PATH_OK);
          note(`V01 ${tag} ${name} clean`, clean.length === 0, clean.join('; '));
        }
        if (mode === 'fonts' && (size.name !== 'small-phone-320x568' || name === 'home')) await capture(page, `${size.name}-${name}`);
        if (name === 'home-calendar') {
          // The short calendar shows the whole month; at 320 the month still fits without a sideways scroll.
          const cal = await page.evaluate(() => {
            const scroller = document.querySelector('.month-scroll');
            const cells = [...document.querySelectorAll('.month-grid button')].map(b => b.getBoundingClientRect());
            return { cells: cells.length, minW: Math.min(...cells.map(r => r.width)), minH: Math.min(...cells.map(r => r.height)),
              overflow: scroller.scrollWidth > scroller.clientWidth + 1, text: document.body.innerText };
          });
          note(`V01 ${tag} calendar month has 30 cells`, cal.cells === 30, String(cal.cells));
          note(`V01 ${tag} calendar cells fit`, !cal.overflow && cal.minW >= 32 && cal.minH >= 43, JSON.stringify(cal));
          note(`V01 ${tag} calendar shows the verified fact`, cal.text.includes('46 GitHub contributions') && cal.text.includes('12 November') && cal.text.includes('32 local records'), cal.text.slice(0, 160));
        }
        if (name === 'home') {
          note(`V01 ${tag} the reduced-motion setting reached the page`, (await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)) === (mode === 'reduced-motion'));
          const fonts = await page.evaluate(() => [...document.fonts].map(font => `${font.family}:${font.status}`));
          const want = mode === 'fallback' ? 'error' : 'loaded';
          note(`V01 ${tag} fonts`, fonts.some(f => f.startsWith('Panchang:' + want)) && fonts.some(f => f.startsWith('Switzer:' + want)), fonts.join());
          if (mode === 'reduced-motion') {
            const motion = await page.evaluate(() => ({
              transition: getComputedStyle(document.querySelector('.record-disc')).transitionDuration,
              animations: document.getAnimations().length
            }));
            note(`V01 ${tag} reduced motion stops transitions and animations`, motion.transition === '0s' && motion.animations === 0, JSON.stringify(motion));
          }
        }
      }
    } finally { await context.close(); }
  }
  serveFonts = true;
}

// ---- Flows: one activation to a fact, keyboard, links, direct loads, reduced motion, chosen track ---------------------
async function flows(browser) {
  // Desktop keyboard and sample journeys.
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 552 } });
  watch(desktop);
  const page = await desktop.newPage();
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('pageerror', error => consoleErrors.push(String(error)));
  try {
    // Fresh visitor clicks Try a sample once: a verified fictional fact is visible.
    await openPage(page, '/', pages.home.heading);
    await page.getByRole('link', { name: /^Try a sample/ }).click();
    await page.waitForFunction(() => location.pathname === '/demo');
    await page.getByRole('heading', { level: 1, name: pages.demo.heading, exact: true }).waitFor();
    const fact = await page.locator('.sample-promise').innerText();
    note('V01 one activation reaches a verified fictional fact', /On 12 November, Ayo made 46 contributions\./.test(fact), fact);
    const summary = await page.locator('.sample-summary').textContent();
    note('V01 sample states the fictional totals', summary.includes('Fictional') && summary.includes('1,455 contributions') && summary.includes('214 active days'), summary);
    note('V01 sample has one selected day', await page.locator('.month-grid [aria-pressed="true"]').count() === 1);
    // Day selection with the keyboard: 13 November is a verified zero.
    const zero = page.getByRole('button', { name: '13 November, 0 contributions' });
    await zero.focus();
    await page.keyboard.press('Enter');
    const zeroFact = await page.locator('.sample-promise').innerText();
    note('V01 keyboard selects a zero day', zeroFact.includes('On 13 November, Ayo made 0 contributions.'), zeroFact);
    note('V01 zero day has zero local records', (await page.locator('.sample-records').innerText()).startsWith('0 local records'), await page.locator('.sample-records').innerText());
    // The chosen day survives leaving the sample and coming Back.
    await page.getByRole('link', { name: /^How the year is counted/ }).click();
    await page.getByRole('heading', { level: 1, name: pages.method.heading, exact: true }).waitFor();
    await page.goBack();
    await page.getByRole('heading', { level: 1, name: pages.demo.heading, exact: true }).waitFor();
    const backFact = await page.locator('.sample-promise').innerText();
    note('V01 Back to the sample restores the chosen day', backFact.includes('On 13 November, Ayo made 0 contributions.'), backFact);
    await openPage(page, '/demo', pages.demo.heading);
    await page.getByRole('button', { name: '13 November, 0 contributions' }).click();
    await page.evaluate(() => { location.hash = 'content'; });
    await page.getByRole('button', { name: /^14 November,/ }).click();
    note('V01 sample moving to another day keeps its live facts atomic', await page.locator('.sample-promise').getAttribute('aria-atomic') === 'true' && await page.locator('.sample-card-facts').getAttribute('aria-atomic') === 'true' && (await page.locator('.sample-card-facts').innerText()).includes('14 November'));
    await page.goBack();
    await page.waitForFunction(() => !location.hash);
    const hashBack = await page.locator('.sample-promise').innerText();
    note('V01 same-page hash Back restores the entry day', hashBack.includes('On 13 November, Ayo made 0 contributions.'), hashBack);
    await openPage(page, '/demo', pages.demo.heading);

    // Month change keeps the calendar working.
    await page.getByRole('button', { name: 'Previous month' }).click();
    note('V01 previous month changes the sample month', (await page.locator('.month-head .mono').textContent()) === 'October / 2025', await page.locator('.month-head .mono').textContent());
    await page.getByRole('button', { name: 'Next month' }).click();
    note('V01 next month returns to November', (await page.locator('.month-head .mono').textContent()) === 'November / 2025', await page.locator('.month-head .mono').textContent());

    // Home: Pick a day opens the full month; Escape closes and returns focus.
    await openPage(page, '/', pages.home.heading);
    const pick = page.getByRole('button', { name: /^Pick a day/ });
    await pick.focus();
    await page.keyboard.press('Enter');
    await page.locator('dialog.calendar[open]').waitFor();
    // Keyboard focus must stay visible on the selected day.
    for (let i = 0; i < 60; i++) {
      if (await page.evaluate(() => document.activeElement?.getAttribute('aria-label')?.startsWith('12 November') === true)) break;
      await page.keyboard.press('Tab');
    }
    const focusRing = await page.evaluate(() => {
      const el = document.activeElement; const cs = getComputedStyle(el);
      return { label: el?.getAttribute('aria-label'), pressed: el?.getAttribute('aria-pressed'), outline: cs.outlineWidth + ' ' + cs.outlineStyle + ' ' + cs.outlineColor, ring: getComputedStyle(el).boxShadow };
    });
    note('V01 the selected day shows the keyboard focus ring', !!focusRing.label?.startsWith('12 November') && focusRing.pressed === 'true' && focusRing.outline === '3px solid rgb(20, 71, 223)', JSON.stringify(focusRing));
    const openFact = await page.locator('dialog.calendar').innerText();
    note('V01 home calendar opens with the verified fact', openFact.includes('46 GitHub contributions') && openFact.includes('12 November') && openFact.includes('32 local records'), openFact.slice(0, 180));
    note('V01 focus moves into the calendar dialog', await page.evaluate(() => !!document.activeElement?.closest('dialog')));
    const nov13 = page.getByRole('button', { name: '13 November, 0 contributions' });
    await nov13.focus();
    await page.keyboard.press('Enter');
    const zeroOpen = await page.locator('dialog.calendar').innerText();
    note('V01 calendar keyboard picks the zero day', zeroOpen.includes('0 GitHub contributions') && zeroOpen.includes('13 November') && zeroOpen.includes('0 local records'), zeroOpen.slice(0, 180));
    // Stepping into December disables Next; focus moves to the Previous arrow instead of being lost.
    await page.getByRole('button', { name: 'Next month' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('dialog.calendar .month-head .mono')?.textContent === 'December / 2025');
    const arrowFocus = await page.evaluate(() => ({ active: document.activeElement?.getAttribute('aria-label'), nextDisabled: document.querySelector('dialog.calendar [aria-label="Next month"]')?.disabled }));
    note('V01 focus moves off a disabled month arrow', arrowFocus.nextDisabled === true && arrowFocus.active === 'Previous month', JSON.stringify(arrowFocus));
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.waitForFunction(() => document.querySelector('dialog.calendar .month-head .mono')?.textContent === 'November / 2025');
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.waitForFunction(() => document.querySelector('dialog.calendar .month-head .mono')?.textContent === 'October / 2025');
    await page.evaluate(() => { (document.activeElement)?.blur(); document.querySelector('dialog.calendar [aria-label="Next month"]')?.click(); });
    await page.waitForFunction(() => document.querySelector('dialog.calendar .month-head .mono')?.textContent === 'November / 2025');
    const notStolen = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? 'body');
    note('V01 an enabled month arrow does not steal focus', notStolen !== 'Previous month', notStolen);
    note('V01 calendar facts are an atomic live region', await page.locator('dialog.calendar [aria-live="polite"]').getAttribute('aria-atomic') === 'true');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    note('V01 Escape closes the calendar and returns focus to Pick a day', (await state(page)).active.startsWith('Pick a day'), JSON.stringify(await state(page)));

    // The calendar strip is reachable by keyboard and shows the month.
    const strip = page.locator('.strip-button');
    await strip.focus();
    await page.keyboard.press('Enter');
    await page.locator('dialog.calendar[open]').waitFor();
    note('V01 calendar strip opens the full month', (await page.locator('dialog.calendar .month-head .mono').textContent()) === 'November / 2025', await page.locator('dialog.calendar .month-head .mono').textContent());
    note('V01 calendar strip keeps the real 365-day heatmap', await page.locator('.heat > span').count() === 365);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));

    // Back closes the calendar first, and a second Back leaves the page.
    await openPage(page, '/how-it-works', pages.method.heading);
    await page.getByRole('link', { name: 'loopfolio home' }).click();
    await page.getByRole('heading', { level: 1, name: pages.home.heading, exact: true }).waitFor();
    await page.getByRole('button', { name: /^Pick a day/ }).click();
    await page.locator('dialog.calendar[open]').waitFor();
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    note('V01 Back closes the calendar and stays on Home', (await state(page)).path === '/' && (await state(page)).dialog === null, JSON.stringify(await state(page)));
    await page.goBack();
    await page.getByRole('heading', { level: 1, name: pages.method.heading, exact: true }).waitFor();
    note('V01 a second Back leaves Home for How it works', (await state(page)).path === '/how-it-works', JSON.stringify(await state(page)));
    await page.goForward();
    await page.getByRole('heading', { level: 1, name: pages.home.heading, exact: true }).waitFor();
    // A reload with the calendar open starts closed and does not leave a duplicate Home step.
    await page.getByRole('button', { name: /^Pick a day/ }).click();
    await page.locator('dialog.calendar[open]').waitFor();
    await page.reload();
    await page.getByRole('heading', { level: 1, name: pages.home.heading, exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForTimeout(150);
    await page.goBack();
    await page.getByRole('heading', { level: 1, name: pages.method.heading, exact: true }).waitFor();
    note('V01 reload with the calendar open leaves no duplicate Home step', (await state(page)).path === '/how-it-works', JSON.stringify(await state(page)));

    // Skip link and heading focus on arrival.
    await openPage(page, '/', pages.home.heading);
    await page.getByRole('link', { name: 'How it works', exact: true }).first().click();
    await page.getByRole('heading', { level: 1, name: pages.method.heading, exact: true }).waitFor();
    note('V01 arrival focuses the page heading', await page.evaluate(() => document.activeElement?.getAttribute('data-heading') !== null));
    await page.goto(origin + '/');
    await page.keyboard.press('Tab');
    note('V01 the first Tab lands on the skip link', await page.evaluate(() => document.activeElement?.classList.contains('skip')));
    await page.keyboard.press('Enter');
    note('V01 the skip link focuses the main content', await page.evaluate(() => document.activeElement?.id === 'content'));

    // Every public link moves inside one document; a test-double chosen track survives the public navigation.
    for (const [name, info] of Object.entries(pages)) {
      await openPage(page, info.path, info.heading);
      const s = await state(page);
      note(`V01 direct load ${name}`, s.path === info.path && s.title === info.title && s.h1 === info.heading, JSON.stringify(s));
      const clean = await page.evaluate(cleanProblems, PATH_OK);
      note(`V01 direct load ${name} is clean`, clean.length === 0, clean.join('; '));
    }
    await openPage(page, '/', pages.home.heading);
    await page.evaluate(() => {
      const root = document.getElementById('audio-root');
      const marker = document.createElement('span');
      marker.dataset.track = 'eastender';
      marker.id = 'test-chosen-track';
      root.append(marker);
      window.__audioRoot = root;
      window.__track = marker;
    });
    const goto = async (linkName, path, heading) => {
      await page.getByRole('link', { name: linkName, exact: true }).first().click();
      await page.waitForFunction(p => location.pathname === p, path);
      await page.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor();
    };
    await goto('How it works', '/how-it-works', pages.method.heading);
    await goto('Privacy', '/privacy', pages.privacy.heading);
    await goto('loopfolio home', '/', pages.home.heading);
    await goto('Try a sample', '/demo', pages.demo.heading);
    await page.goBack();
    await page.getByRole('heading', { level: 1, name: pages.home.heading, exact: true }).waitFor();
    await page.goBack();
    await page.getByRole('heading', { level: 1, name: pages.privacy.heading, exact: true }).waitFor();
    await page.goForward();
    await page.getByRole('heading', { level: 1, name: pages.home.heading, exact: true }).waitFor();
    const kept = await page.evaluate(() => {
      const root = document.getElementById('audio-root');
      const track = document.getElementById('test-chosen-track');
      return {
        sameRoot: root === window.__audioRoot,
        sameTrack: track === window.__track && track?.dataset.track === 'eastender',
        roots: document.querySelectorAll('#audio-root').length,
        navigation: performance.getEntriesByType('navigation').length
      };
    });
    note('V01 the chosen track (test double) is preserved across public navigation', kept.sameRoot && kept.sameTrack && kept.roots === 1, JSON.stringify(kept));
    note('V01 public navigation never reloads the document', kept.navigation === 1, JSON.stringify(kept));
    const clean = await page.evaluate(cleanProblems, PATH_OK);
    note('V01 no storage, tracking or external link after navigation', clean.length === 0, clean.join('; '));

    // Every anchor on every public page points at a page that loads directly.
    for (const info of Object.values(pages)) {
      await openPage(page, info.path, info.heading);
      const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') ?? ''));
      const seen = new Set();
      for (const href of links) {
        if (seen.has(href)) continue;
        seen.add(href);
        const url = new URL(href, origin);
        note(`V01 link ${info.path} -> ${href} stays on this origin`, url.origin === origin, href);
        note(`V01 link ${info.path} -> ${href} has no query`, url.search === '', href);
        note(`V01 link ${info.path} -> ${href} is a known page`, PATH_OK.includes(url.pathname.replace(/(.)\/$/, '$1')), href);
        const probe = await desktop.newPage();
        try {
          await probe.goto(origin + url.pathname + url.search + url.hash);
          await probe.locator('h1').first().waitFor({ timeout: 5000 });
          const heading = await probe.locator('h1').first().innerText();
          note(`V01 link ${href} resolves on direct load`, heading.length > 0 && heading !== 'Page not found', heading);
          const fragmentOk = await probe.evaluate(() => !location.hash || !!document.getElementById(decodeURIComponent(location.hash.slice(1))));
          note(`V01 link ${href} fragment target exists at destination`, fragmentOk, href);
        } catch (error) {
          note(`V01 link ${href} resolves on direct load`, false, String(error).split('\n')[0]);
        } finally { await probe.close(); }
      }
    }
  } catch (error) {
    note('V01 flows', false, String(error).split('\n').slice(0, 4).join(' | '));
  } finally { await desktop.close(); }

  // Reduced motion and the phone menu path.
  const reduced = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  watch(reduced);
  const rp = await reduced.newPage();
  try {
    for (const info of [pages.home, pages.method, pages.privacy, pages.demo]) {
      await openPage(rp, info.path, info.heading);
      const motion = await rp.evaluate(() => ({ setting: matchMedia('(prefers-reduced-motion: reduce)').matches, animations: document.getAnimations().length,
        transition: getComputedStyle(document.querySelector('h1')).transitionDuration }));
      note(`V01 reduced motion on ${info.path}`, motion.setting && motion.animations === 0 && motion.transition === '0s', JSON.stringify(motion));
    }
    await openPage(rp, '/', pages.home.heading);
    await rp.getByRole('button', { name: 'Menu' }).tap();
    await rp.locator('dialog.menu[open]').waitFor();
    await rp.locator('dialog.menu a', { hasText: 'How it works' }).tap();
    await rp.getByRole('heading', { level: 1, name: pages.method.heading, exact: true }).waitFor();
    note('V01 phone menu reaches How it works', (await state(rp)).path === '/how-it-works' && (await state(rp)).dialog === null, JSON.stringify(await state(rp)));
    const clean = await rp.evaluate(cleanProblems, PATH_OK);
    note('V01 phone menu path is clean', clean.length === 0, clean.join('; '));
  } catch (error) {
    note('V01 reduced motion flows', false, String(error).split('\n').slice(0, 4).join(' | '));
  } finally { await reduced.close(); }
}

// ---- V01 again at real 200% Page zoom, set through Chrome's own settings page ---------------------------------------
async function zoomPass() {
  for (const mode of ['fonts', 'fallback']) for (const size of sizes) {
    serveFonts = mode === 'fonts';
    const context = await chromium.launchPersistentContext('', { viewport: { width: size.width, height: size.height }, hasTouch: size.touch, channel: 'chromium', executablePath: chromePath });
    watch(context);
    try {
      const page = context.pages()[0] ?? await context.newPage();
      if (mode !== 'fallback') page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
      page.on('pageerror', error => consoleErrors.push(String(error)));
      await page.goto('chrome://settings/appearance');
      const control = page.getByRole('combobox', { name: 'Page zoom' });
      await control.selectOption({ label: '200%' });
      const zoomedStates = [
        ['home', async () => { await openPage(page, '/', pages.home.heading); }],
        ['home-calendar', async () => { await openPage(page, '/', pages.home.heading); await openHomeDialog(page, 'pick'); }],
        ['method', async () => { await openPage(page, '/how-it-works', pages.method.heading); }],
        ['privacy', async () => { await openPage(page, '/privacy', pages.privacy.heading); }],
        ['demo', async () => { await openPage(page, '/demo', pages.demo.heading); }],
        ['menu', async () => { await openPage(page, '/', pages.home.heading); await page.getByRole('button', { name: 'Menu' }).click(); await page.locator('dialog.menu[open]').waitFor(); }]
      ];
      for (const [name, setup] of zoomedStates) {
        await setup();
        await page.evaluate(() => document.fonts.ready);
        const viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
        if (name === 'home') note(`V01 zoom ${mode} ${size.name} is real 200% zoom`, viewport[0] === size.width / 2 && viewport[2] === 2, JSON.stringify(viewport));
        const problems = await page.evaluate(layoutProblems, true);
        note(`V01 zoom ${mode} ${size.name} ${name}`, problems.length === 0, problems.join('; '));
        if (captureDir && mode === 'fonts') await captureViewport(page, `zoom200-${size.name}-${name}`);
        const unreachable = await page.evaluate(() => {
          const modal = document.querySelector('dialog[open]');
          return [...document.querySelectorAll('a, button')].filter(el => {
            const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
            if (r.width === 0 || s.visibility === 'hidden' || el.classList.contains('skip')) return false;
            if (modal ? !modal.contains(el) : el.closest('dialog')) return false;
            const scroller = el.closest('.month-scroll');
            if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) return false;
            const fixed = !!el.closest('dialog');
            return fixed ? r.left < -1 || r.right > innerWidth + 1 : r.left + scrollX < -1;
          }).map(el => el.innerText.trim());
        });
        note(`V01 zoom ${mode} ${size.name} ${name} controls off the left edge`, unreachable.length === 0, unreachable.join());
        if (name === 'home-calendar') {
          const box = await page.locator('dialog.calendar').evaluate(d => { const r = d.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: innerWidth, vh: innerHeight }; });
          note(`V01 zoom ${mode} ${size.name} calendar dialog sits in the viewport`, box.left >= -1 && box.top >= -1 && box.right <= box.vw + 1 && box.bottom <= box.vh + 1, JSON.stringify(box));
          const dayBtn = page.getByRole('button', { name: '13 November, 0 contributions' });
          await dayBtn.scrollIntoViewIfNeeded();
          await dayBtn.click();
          const calText = await page.locator('dialog.calendar').innerText();
          note(`V01 zoom ${mode} ${size.name} can pick a day in the calendar`, calText.includes('0 GitHub contributions') && calText.includes('13 November') && calText.includes('0 local records'), calText.slice(0, 140));
          const closeBtn = page.getByRole('button', { name: 'Close calendar' });
          await closeBtn.scrollIntoViewIfNeeded();
          const closeBox = await closeBtn.boundingBox();
          note(`V01 zoom ${mode} ${size.name} Close calendar is reachable`, !!closeBox && closeBox.x >= -1 && closeBox.y >= -1 && closeBox.x + closeBox.width <= viewport[0] + 1 && closeBox.y + closeBox.height <= viewport[1] + 1, JSON.stringify(closeBox));
          await closeBtn.click();
          await page.waitForFunction(() => !document.querySelector('dialog[open]'));
          note(`V01 zoom ${mode} ${size.name} calendar closes`, true);
        }
        if (name === 'menu') {
          const box = await page.locator('dialog.menu').evaluate(d => { const r = d.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: innerWidth, vh: innerHeight }; });
          note(`V01 zoom ${mode} ${size.name} phone menu sits in the viewport`, box.left >= -1 && box.top >= -1 && box.right <= box.vw + 1 && box.bottom <= box.vh + 1, JSON.stringify(box));
          await page.locator('dialog.menu a', { hasText: 'Privacy' }).click();
          await page.getByRole('heading', { level: 1, name: pages.privacy.heading, exact: true }).waitFor();
          note(`V01 zoom ${mode} ${size.name} phone menu navigates`, (await state(page)).path === '/privacy' && (await state(page)).dialog === null, JSON.stringify(await state(page)));
        }
      }
    } finally { await context.close(); }
  }
  serveFonts = true;
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  if (!only || only === 'layout') await layoutMatrix(browser);
  if (!only || only === 'flows') await flows(browser);
  if (!only || only === 'zoom') await zoomPass(browser);
  note('only this origin was requested', external.length === 0, external.slice(0, 5).join(', '));
  note('no console or page errors', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
  rmSync(out, { recursive: true, force: true });
}
if (failures.length) { console.error(`FAIL (${failures.length}):\n - ` + failures.join('\n - ')); process.exit(1); }
const ran = !only ? ['layout', 'flows', 'zoom'] : [only];
console.log('PASS: B02 public entrance checks ran: ' + ran.join(', ') + '. See the evidence file for the full matrix.');
