// Loopfolio B01: V01 (layout) and V02 (navigation) in real Chrome, against a temporary production build served on 127.0.0.1.
// Not part of `node --test`: it needs Chrome and a Playwright install that is not a project dependency.
//   LOOPFOLIO_CHROME=<chrome.exe>  LOOPFOLIO_PLAYWRIGHT=<folder that holds node_modules/playwright>
//   LOOPFOLIO_CAPTURE_DIR=<new folder>   (optional: saves screenshots)
//   LOOPFOLIO_ONLY=layout|flows|zoom     (optional: run one part)
//   node browser/tests/navigation/chrome.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
if (captureDir) mkdirSync(captureDir, { recursive: true });
const here = import.meta.dirname;
const fontDir = resolve(here, '../../../web/public/fonts');

// ---- A temporary production build, and a loopback server this script owns --------------------------------------------
const out = mkdtempSync(join(tmpdir(), 'loopfolio-b01-'));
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
  // A real server answers a page address with the one document, as `vite preview` does.
  if (existsSync(file) && extname(url)) return send(200, readFileSync(file), types[extname(url)] ?? 'application/octet-stream');
  return send(200, readFileSync(join(out, 'index.html')), 'text/html');
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

const failures = [];
/** Every request any page made to somewhere other than this origin. It must stay empty. */
const external = [];
const watch = context => context.on('request', request => { const url = request.url(); if (!url.startsWith(origin) && !url.startsWith('about:') && !url.startsWith('data:')) external.push(url); });
const note = (label, ok, detail = '') => { if (!ok) failures.push(label + (detail ? ': ' + detail : '')); };
const sizes = [
  { name: 'desktop-1280x552', width: 1280, height: 552, touch: false },
  { name: 'phone-390x844', width: 390, height: 844, touch: true },
  { name: 'small-phone-320x568', width: 320, height: 568, touch: true }
];

// ---- Checks that run inside the page -------------------------------------------------------------------------------
const layoutProblems = zoomed => {
  const problems = [];
  const vw = innerWidth, vh = innerHeight;
  const label = el => (el.getAttribute('aria-label') || el.innerText || el.tagName).trim().slice(0, 40);
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  // While a modal dialog is open the page behind it is inert: only the dialog's own controls count.
  const modal = document.querySelector('dialog[open]');
  const open = el => modal ? modal.contains(el) : !el.closest('dialog');
  const controls = [...document.querySelectorAll('a, button, input')].filter(el => shown(el) && open(el) && !el.classList.contains('skip'));
  // Reflow: at every size, and at 200% zoom too, the page never needs a sideways scroll.
  if (document.documentElement.scrollWidth > vw + 1) problems.push(`horizontal overflow: ${document.documentElement.scrollWidth} > ${vw}`);
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.right > vw + 1) problems.push('control outside the viewport: ' + label(el));
    if (el.tagName !== 'INPUT' && (r.height < 43 || r.width < 43) && !el.matches('.wordmark span')) problems.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${label(el)}`);
  }
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
    const a = controls[i], b = controls[j];
    if (a.contains(b) || b.contains(a)) continue;
    const r = a.getBoundingClientRect(), s = b.getBoundingClientRect();
    const w = Math.min(r.right, s.right) - Math.max(r.left, s.left), h = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top);
    if (w > 2 && h > 2) problems.push(`overlap: ${label(a)} / ${label(b)}`);
  }
  for (const el of document.querySelectorAll('h1, h2, p, dt, dd, .cell, .pill, .chapter-list button, .wordmark')) {
    if (!shown(el) || !open(el) || el.classList.contains('sr-only')) continue;
    if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible') problems.push('clipped text: ' + label(el));
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1) problems.push('text beyond the viewport: ' + label(el));
  }
  if (modal && modal.scrollWidth > modal.clientWidth + 1) problems.push(`the open dialog scrolls sideways (${modal.scrollWidth} > ${modal.clientWidth})`);
  const header = document.querySelector('header'), main = document.querySelector('main');
  if (header && main && header.getBoundingClientRect().bottom > main.getBoundingClientRect().top + 1) problems.push('header overlaps the page');
  const stageBottom = document.querySelector('.stage-bottom'), stageBody = document.querySelector('.stage-body');
  if (stageBottom && stageBody && stageBody.getBoundingClientRect().bottom > stageBottom.getBoundingClientRect().top + 1) problems.push('chapter content overlaps the bottom bar');
  if (!zoomed && stageBottom && stageBottom.getBoundingClientRect().bottom > vh + 1) problems.push(`chapter bottom bar is below the viewport (${Math.round(stageBottom.getBoundingClientRect().bottom)} > ${vh})`);
  return [...new Set(problems)];
};

const privacyProblems = () => {
  const problems = [];
  const state = history.state;
  if (location.search || location.hash) problems.push('query or hash in the address');
  if (/\d{4}-\d{2}-\d{2}|chapter|peak|rhythm|quiet|day/i.test(location.pathname + document.title)) problems.push('private word in the address or title: ' + location.pathname + ' | ' + document.title);
  if (state && Object.keys(state).some(key => !['handle', 'menu'].includes(key))) problems.push('unexpected history state keys: ' + Object.keys(state));
  if (state?.handle && !/^[0-9a-z]{18}$/.test(state.handle)) problems.push('handle is not opaque: ' + state.handle);
  return problems;
};

async function capture(page, name) { if (captureDir) await page.screenshot({ path: join(captureDir, name + '.png') }); }
const state = page => page.evaluate(() => ({ path: location.pathname, title: document.title, h1: document.querySelector('h1')?.textContent ?? null,
  active: document.activeElement?.getAttribute('data-focus-id') ?? document.activeElement?.tagName, dialog: document.querySelector('dialog[open]')?.className ?? null,
  week: document.querySelector('input[type=range]')?.value ?? null, outline: getComputedStyle(document.activeElement).outlineWidth + ' ' + getComputedStyle(document.activeElement).outlineStyle }));

async function openApp(page) {
  // Going to the address that is already open is a reload to Chrome, and a reload shows the safe entry. Start from a blank page.
  await page.goto('about:blank');
  await page.goto(origin + '/app');
  try {
    await page.getByRole('heading', { name: 'Make it yours.' }).waitFor({ timeout: 8000 });
  } catch (error) {
    const seen = await page.evaluate(() => ({ url: location.href, text: document.body.innerText.slice(0, 200), count: document.querySelectorAll('h1').length, heading: document.querySelector('h1')?.outerHTML }));
    throw new Error('entry heading not visible: ' + JSON.stringify(seen));
  }
}
async function openChapter(page, index = 1) {
  await openApp(page);
  await page.getByRole('button', { name: /Open synthetic chapters/ }).click();
  await page.getByRole('heading', { name: 'Chapters' }).waitFor();
  await page.locator(`[data-focus-id="chapter-${index}"]`).click();
  await page.locator('.stage').waitFor();
}

// ---- V01: the layout matrix ------------------------------------------------------------------------------------------
async function layoutMatrix(browser) {
  for (const size of sizes) for (const mode of ['fonts', 'fallback', 'reduced-motion']) {
    serveFonts = mode !== 'fallback';
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch,
      reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference' });
    watch(context);
    const page = await context.newPage();
    const tag = `${size.name}/${mode}`;
    try {
      const states = [
        ['home', async () => { await page.goto(origin + '/'); await page.getByRole('heading', { level: 1 }).waitFor(); }],
        ['privacy', async () => { await page.goto(origin + '/privacy'); await page.getByRole('heading', { name: 'Where your data goes.' }).waitFor(); }],
        ['not-found', async () => { await page.goto(origin + '/nowhere'); await page.getByRole('heading', { name: 'Page not found' }).waitFor(); }],
        ['app-entry', async () => { await openApp(page); }],
        ['chapters', async () => { await openApp(page); await page.getByRole('button', { name: /Open synthetic chapters/ }).click(); await page.getByRole('heading', { name: 'Chapters' }).waitFor(); }],
        ['chapter', async () => { await openChapter(page, 1); }],
        ['day-dialog', async () => { await openChapter(page, 1); await page.locator('.cell').nth(2).click(); await page.locator('dialog.day[open]').waitFor(); }],
        ['safe-entry', async () => { await openChapter(page, 1); await page.reload(); await page.getByRole('heading', { name: /could not restore/ }).waitFor(); }]
      ];
      if (size.touch) states.push(['menu', async () => { await page.goto(origin + '/'); await page.getByRole('button', { name: 'Menu' }).click(); await page.locator('dialog.menu[open]').waitFor(); }]);
      for (const [name, setup] of states) {
        await setup();
        await page.evaluate(() => document.fonts.ready);
        const problems = await page.evaluate(layoutProblems, false);
        note(`V01 ${tag} ${name}`, problems.length === 0, problems.join('; '));
        if (mode === 'fonts' && size.name !== 'small-phone-320x568') await capture(page, `${size.name}-${name}`);
        if (name === 'home') {
          note(`V01 ${tag} the reduced-motion setting reached the page`, (await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)) === (mode === 'reduced-motion'));
          const fonts = await page.evaluate(() => [...document.fonts].map(font => `${font.family}:${font.status}`));
          const want = mode === 'fallback' ? 'error' : 'loaded';
          note(`V01 ${tag} fonts`, fonts.some(f => f.startsWith('Panchang:' + want)) && fonts.some(f => f.startsWith('Switzer:' + want)), fonts.join());
        }
      }
    } finally { await context.close(); }
  }
  serveFonts = true;
}

// ---- V02: navigation ------------------------------------------------------------------------------------------------
async function flows(browser) {
  for (const size of sizes) {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch });
    watch(context);
    const page = await context.newPage();
    const tag = size.name;
    const check = async (label, expected) => {
      const s = await state(page);
      for (const [key, value] of Object.entries(expected)) note(`V02 ${tag} ${label} (${key})`, s[key] === value, `expected ${JSON.stringify(value)}, got ${JSON.stringify(s[key])}`);
      const problems = await page.evaluate(privacyProblems);
      note(`V02 ${tag} ${label} privacy`, problems.length === 0, problems.join('; '));
      return s;
    };
    try {
      // Chapter, to a day, and back.
      await openChapter(page, 1);
      await check('chapter opened', { path: '/app', title: 'App · loopfolio', h1: 'Peak', dialog: null });
      const cell = page.locator('[data-focus-id^="cell-"]').nth(3);
      const cellId = await cell.getAttribute('data-focus-id');
      // Move the slider first, so Back must restore the week too.
      await page.locator('input[type=range]').focus();
      await page.keyboard.press('ArrowRight');
      await check('slider key moves the week and not the chapter', { h1: 'Peak', week: '1' });
      // The slider keeps the focus: a second key press moves it again.
      note(`V02 ${tag} the slider keeps focus after a step`, await page.evaluate(() => document.activeElement?.matches('input[type=range]')));
      await page.keyboard.press('ArrowRight');
      await check('a second slider step', { week: '2', h1: 'Peak' });
      await page.keyboard.press('ArrowLeft');
      await check('and back one step', { week: '1', h1: 'Peak' });
      const weekCell = page.locator('[data-focus-id^="cell-"]').nth(3);
      const weekCellId = await weekCell.getAttribute('data-focus-id');
      note(`V02 ${tag} the week changed the cells`, weekCellId !== cellId, weekCellId);
      await weekCell.focus();
      await page.keyboard.press('Enter');
      const open = await check('day dialog open', { dialog: 'day', h1: 'Peak' });
      note(`V02 ${tag} focus moved into the dialog`, await page.evaluate(() => !!document.activeElement?.closest('dialog')), JSON.stringify(open));
      await page.keyboard.press('Escape');
      await check('Escape closes the dialog and returns focus to the cell', { dialog: null, h1: 'Peak', active: weekCellId, week: '1' });
      note(`V02 ${tag} visible focus ring`, /^3px solid/.test((await state(page)).outline), (await state(page)).outline);
      // Back from an open dialog closes only that dialog.
      await weekCell.click();
      await page.goBack();
      await check('Back closes only the dialog', { dialog: null, h1: 'Peak', active: weekCellId, week: '1' });
      // Escape in the slider, with nothing open, does nothing.
      await page.locator('input[type=range]').focus();
      await page.keyboard.press('Escape');
      await check('Escape with nothing open changes nothing', { path: '/app', h1: 'Peak' });
      // An arrow outside the slider changes chapter in place: Back then leaves the chapter, not the previous chapter.
      await page.locator('[data-focus-id="all-chapters"]').focus();
      await page.keyboard.press('ArrowRight');
      await check('arrow key moves to the next chapter', { h1: 'Quiet', dialog: null });
      await page.goBack();
      await check('Back leaves the chapter for the list and restores focus', { h1: 'Chapters', active: 'chapter-1' });
      await page.goBack();
      await check('Back reaches the entry', { h1: 'Make it yours.' });
      // Forward again, and a long way round through public pages keeps the audio root.
      await page.goForward();
      await page.goForward();
      await check('Forward returns to the chapter', { h1: 'Quiet' });

      // Touch: a swipe changes chapter, a swipe that starts on the slider does not.
      if (size.touch) {
        await openChapter(page, 0);
        const cdp = await context.newCDPSession(page);
        const swipe = async (x1, y1, x2, y2) => {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x2, y: y2 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const box = await page.locator('.stage-top').boundingBox();
        // Away from the screen edge: a swipe that starts at the edge is the browser's own Back gesture.
        await swipe(box.x + box.width - 90, box.y + 12, box.x + 60, box.y + 14);
        await check('swipe left moves to the next chapter', { h1: 'Peak' });
        await swipe(box.x + 90, box.y + 12, box.x + box.width - 60, box.y + 14);
        await check('swipe right moves back', { h1: 'Rhythm' });
        const slider = await page.locator('input[type=range]').boundingBox();
        await swipe(slider.x + slider.width - 20, slider.y + slider.height / 2, slider.x + 10, slider.y + slider.height / 2);
        await check('a swipe on the slider does not change chapter', { h1: 'Rhythm' });
        // Phone menu: opens, Back closes only the menu, a menu link navigates without leaving an open menu behind.
        await page.goto(origin + '/');
        await page.getByRole('button', { name: 'Menu' }).tap();
        await check('menu open', { dialog: 'menu' });
        await page.goBack();
        await check('Back closes only the menu', { dialog: null, path: '/', h1: 'Your year in code. Press play.' });
        await page.getByRole('button', { name: 'Menu' }).tap();
        await page.locator('dialog.menu a', { hasText: 'Privacy' }).tap();
        await check('a menu link navigates and closes the menu', { path: '/privacy', dialog: null, h1: 'Where your data goes.' });
        await page.goBack();
        await check('Back after a menu link goes to the page before, not to an open menu', { path: '/', dialog: null });
      }

      // Public pages, direct loads, and the stable audio root.
      for (const path of ['/', '/demo', '/how-it-works', '/soundtrack', '/privacy']) {
        await page.goto(origin + path);
        const s = await state(page);
        note(`V02 ${tag} direct load ${path}`, s.path === path && !!s.h1 && s.h1 !== 'Page not found' && s.title.includes('loopfolio') && !s.title.startsWith('Page not found'), JSON.stringify(s));
      }
      await page.goto(origin + '/');
      await page.evaluate(() => { window.__audioRoot = document.getElementById('audio-root'); window.__mounted = window.__audioRoot.dataset.mounted; });
      for (const link of [['Try a sample', '/demo'], ['Open app', '/app']]) {
        await page.getByRole('link', { name: new RegExp('^' + link[0]) }).first().click();
        await page.waitForFunction(path => location.pathname === path, link[1]);
      }
      await page.goBack(); await page.goBack(); await page.goForward();
      const same = await page.evaluate(() => document.getElementById('audio-root') === window.__audioRoot && window.__audioRoot.dataset.mounted === window.__mounted && document.querySelectorAll('#audio-root').length === 1);
      note(`V02 ${tag} the audio root is the same node across moves`, same);
      note(`V02 ${tag} the document was never reloaded`, await page.evaluate(() => performance.getEntriesByType('navigation').length === 1 && !!window.__audioRoot));

      // Reload and a forged handle show the safe entry, and offer a way back in.
      await openChapter(page, 2);
      await page.reload();
      const lost = await check('reload shows the safe entry', { h1: 'We could not restore that place.', path: '/app', title: 'App · loopfolio' });
      note(`V02 ${tag} nothing about the chapter in the safe entry`, !/quiet|chapter/i.test(await page.locator('main').innerText()), lost.h1);
      await page.getByRole('button', { name: 'Start from the beginning' }).click();
      await check('the safe entry leads back to the entry', { h1: 'Make it yours.' });
      await page.evaluate(() => { history.pushState({ handle: 'forged' }, '', '/app'); dispatchEvent(new PopStateEvent('popstate', { state: { handle: 'forged' } })); });
      note(`V02 ${tag} a forged handle shows the safe entry`, (await state(page)).h1 === 'We could not restore that place.');
      // The address is only ever /app, so a copied address cannot carry a place.
      note(`V02 ${tag} not found offers a way home`, await (async () => { await page.goto(origin + '/app/callback'); return (await page.getByRole('link', { name: /Back to home/ }).count()) === 1; })());
    } catch (error) {
      note(`V02 ${tag} flow`, false, String(error).split('\n').slice(0, 4).join(' | '));
    } finally { await context.close(); }
  }
}

// ---- V02, the edges: history entries, scroll, focus and the dialog backdrop ---------------------------------------------------
async function edges(browser) {
  // Desktop: the history entry of a public page stays clean, the same address is not pushed twice, padding is not backdrop.
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 552 } });
  const page = await desktop.newPage();
  try {
    await page.goto('about:blank');
    await page.goto(origin + '/');
    await page.getByRole('link', { name: /^Open app/ }).first().click();
    await page.waitForFunction(() => location.pathname === '/app');
    await page.goBack();
    await page.waitForFunction(() => location.pathname === '/');
    note('V02 edges leaving /app does not write a handle onto the public page entry', await page.evaluate(() => history.state === null), JSON.stringify(await page.evaluate(() => history.state)));
    // The address we are on is not pushed again: the entry to go Forward to is still there.
    await page.getByRole('link', { name: 'loopfolio home' }).click();
    await page.goForward();
    note('V02 edges the same address is not pushed twice (Forward still reaches /app)', (await page.evaluate(() => location.pathname)) === '/app');
    await page.goBack();
    await openChapter(page, 1);
    await page.locator('.cell').nth(2).click();
    await page.locator('dialog.day[open]').waitFor();
    // Two close requests before the browser moves are one Back, not two.
    await openChapter(page, 1);
    await page.locator('.cell').nth(2).click();
    await page.locator('dialog.day[open]').waitFor();
    await page.evaluate(() => { const close = document.querySelector('dialog.day .pill'); close.click(); close.click(); });
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForTimeout(300);
    note('V02 edges a double close goes Back once', (await state(page)).h1 === 'Peak', JSON.stringify(await state(page)));
    await page.locator('.cell').nth(2).click();
    await page.locator('dialog.day[open]').waitFor();
    await page.evaluate(() => { document.querySelector('dialog.day .pill').click(); document.querySelector('dialog.day')?.dispatchEvent(new Event('cancel', { cancelable: true })); });
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForTimeout(300);
    note('V02 edges Close then Escape goes Back once', (await state(page)).h1 === 'Peak', JSON.stringify(await state(page)));
    await page.locator('.cell').nth(2).click();
    await page.locator('dialog.day[open]').waitFor();
    // 14 px in from the corner: inside the rounded corner, in the dialog's padding.
    await page.locator('dialog.day').click({ position: { x: 14, y: 14 } });
    note('V02 edges a click on the dialog padding does not close it', (await state(page)).dialog === 'day');
    await page.mouse.click(6, 300);
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    note('V02 edges a click on the backdrop closes it', (await state(page)).dialog === null);
  } finally { await desktop.close(); }

  // The opener gets its focus back, and an inbound query or hash is not kept.
  const opener = await browser.newContext({ viewport: { width: 1280, height: 552 } });
  const op = await opener.newPage();
  try {
    await openApp(op);
    await op.locator('[data-focus-id="open-chapters"]').focus();
    await op.keyboard.press('Enter');
    await op.getByRole('heading', { name: 'Chapters' }).waitFor();
    await op.goBack();
    await op.getByRole('heading', { name: 'Make it yours.' }).waitFor();
    note('V02 edges Back to the entry returns focus to the button that opened the next place', await op.evaluate(() => document.activeElement?.getAttribute('data-focus-id') === 'open-chapters'));
    await op.goto('about:blank');
    await op.goto(origin + '/app?account=example#example');
    await op.getByRole('heading', { name: 'Make it yours.' }).waitFor();
    const clean = await op.evaluate(() => [location.search, location.hash, JSON.stringify(history.state)]);
    note('V02 edges an inbound query and hash are not kept', clean[0] === '' && clean[1] === '' && /^\{"handle":"[0-9a-z]{18}"\}$/.test(clean[2]), JSON.stringify(clean));
  } finally { await opener.close(); }

  // The safe entry, and Start from the beginning, show no inbound query or hash.
  const lost = await browser.newContext({ viewport: { width: 1280, height: 552 } });
  const lp = await lost.newPage();
  try {
    await openChapter(lp, 1);
    await lp.evaluate(() => history.replaceState(history.state, '', '/app?account=example#example'));
    await lp.reload();
    await lp.getByRole('heading', { name: /could not restore/ }).waitFor();
    note('V02 edges the safe entry shows no inbound query or hash', await lp.evaluate(() => location.search === '' && location.hash === ''), await lp.evaluate(() => location.href));
    await lp.getByRole('button', { name: 'Start from the beginning' }).click();
    note('V02 edges Start from the beginning leaves a clean address and entry', await lp.evaluate(() => location.search === '' && location.hash === '' && /^\{"handle":"[0-9a-z]{18}"\}$/.test(JSON.stringify(history.state))), await lp.evaluate(() => location.href + ' ' + JSON.stringify(history.state)));
  } finally { await lost.close(); }

  // R1 and R2: a long session must not push a live history entry out of the handle store.
  const longRun = await browser.newContext({ viewport: { width: 1280, height: 552 } });
  const lr = await longRun.newPage();
  try {
    await openChapter(lr, 0);
    for (let i = 0; i < 110; i++) {
      await lr.locator('.cell').nth(0).click();
      await lr.locator('dialog.day[open]').waitFor();
      await lr.keyboard.press('Escape');
      await lr.waitForFunction(() => !document.querySelector('dialog[open]'));
    }
    await lr.goBack();
    await lr.getByRole('heading', { name: 'Chapters' }).waitFor({ timeout: 4000 }).catch(() => {});
    note('V02 edges Back after 110 day open and close cycles still reaches the chapter list', (await state(lr)).h1 === 'Chapters', JSON.stringify(await state(lr)));
    await openChapter(lr, 0);
    for (let i = 0; i < 60; i++) { await lr.getByRole('button', { name: /^Next/ }).click(); await lr.getByRole('button', { name: 'Previous chapter' }).click(); }
    await lr.goBack();
    await lr.getByRole('heading', { name: 'Chapters' }).waitFor({ timeout: 4000 }).catch(() => {});
    note('V02 edges Back after 120 Next and Previous moves still reaches the chapter list', (await state(lr)).h1 === 'Chapters', JSON.stringify(await state(lr)));
  } finally { await longRun.close(); }

  // R3: a callback address that is not a page yet must not keep the protocol query or hash.
  const cb = await browser.newContext({ viewport: { width: 1280, height: 552 } });
  const cp = await cb.newPage();
  try {
    await cp.goto(origin + '/app/callback?code=FAKE_CODE&state=FAKE_STATE#FAKE_FRAGMENT');
    await cp.getByRole('heading', { name: 'Page not found' }).waitFor();
    note('V02 edges /app/callback keeps no query or hash in the address', await cp.evaluate(() => location.search === '' && location.hash === '' && !location.href.includes('FAKE')), await cp.evaluate(() => location.href));
    // A path that starts with two slashes must not be read as another host.
    await cp.goto(origin + '//example.test/path?code=FAKE_CODE#FAKE_FRAGMENT');
    await cp.getByRole('heading', { name: 'Page not found' }).waitFor({ timeout: 4000 });
    note('V02 edges a missing path that starts with two slashes still renders and keeps no query or hash', await cp.evaluate(() => location.pathname === '//example.test/path' && location.origin === ('http://127.0.0.1:' + location.port) && location.search === '' && location.hash === ''), await cp.evaluate(() => location.href));
  } finally { await cb.close(); }

  // A short phone, so the page scrolls: opening and closing a surface must not move it.
  const phone = await browser.newContext({ viewport: { width: 360, height: 420 }, hasTouch: true, isMobile: true });
  const small = await phone.newPage();
  try {
    await openChapter(small, 1);
    await small.evaluate(() => scrollTo(0, 90));
    const y = await small.evaluate(() => scrollY);
    note('V02 edges the short phone page really scrolls', y > 40, String(y));
    // Open the menu without scrolling to its button (the header has scrolled away), then close it with Back.
    const focusedBefore = await small.evaluate(() => document.activeElement?.outerHTML.slice(0, 80));
    await small.evaluate(() => document.querySelector('.menu-button').click());
    await small.locator('dialog.menu[open]').waitFor();
    await small.goBack();
    await small.waitForFunction(() => !document.querySelector('dialog[open]'));
    note('V02 edges closing the menu does not move the page', Math.abs((await small.evaluate(() => scrollY)) - y) < 2, String(await small.evaluate(() => scrollY)));
    note('V02 edges closing the menu returns focus to where it was', (await small.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))) === focusedBefore);
    await small.locator('.cell').nth(1).tap();
    await small.locator('dialog.day[open]').waitFor();
    note('V02 edges opening a day does not move the page', Math.abs((await small.evaluate(() => scrollY)) - y) < 2, String(await small.evaluate(() => scrollY)));
    await small.keyboard.press('Escape');
    await small.waitForFunction(() => !document.querySelector('dialog[open]'));
    note('V02 edges closing the day returns to the same scroll', Math.abs((await small.evaluate(() => scrollY)) - y) < 2, String(await small.evaluate(() => scrollY)));
    // Forward reopens the day where the page was, not at the top.
    await small.locator('.cell').nth(1).tap();
    await small.locator('dialog.day[open]').waitFor();
    await small.goBack();
    await small.waitForFunction(() => !document.querySelector('dialog[open]'));
    await small.goForward();
    await small.locator('dialog.day[open]').waitFor();
    note('V02 edges Forward reopens the day at the same scroll', Math.abs((await small.evaluate(() => scrollY)) - y) < 2, String(await small.evaluate(() => scrollY)));
    await small.goBack();
    await small.waitForFunction(() => !document.querySelector('dialog[open]'));
    // A swipe inside a dialog is not a swipe between chapters.
    const cdp = await phone.newCDPSession(small);
    await small.locator('.cell').nth(1).tap();
    await small.locator('dialog.day[open]').waitFor();
    const heading = await small.evaluate(() => document.querySelector('h1').textContent);
    const box = await small.locator('dialog.day').boundingBox();
    for (const [from, to] of [[box.x + box.width - 40, box.x + 40], [box.x + 40, box.x + box.width - 40]]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y: box.y + 60 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (from + to) / 2, y: box.y + 62 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to, y: box.y + 64 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    note('V02 edges a swipe inside the dialog does not change chapter', (await small.evaluate(() => document.querySelector('h1').textContent)) === heading && (await state(small)).dialog === 'day');
    await small.keyboard.press('Escape');
    await small.waitForFunction(() => !document.querySelector('dialog[open]'));
    // Choosing the page you are on closes the menu.
    await small.goto('about:blank'); await small.goto(origin + '/privacy');
    await small.getByRole('button', { name: 'Menu' }).tap();
    await small.locator('dialog.menu[open]').waitFor();
    await small.locator('dialog.menu a', { hasText: 'Privacy' }).tap();
    await small.waitForFunction(() => !document.querySelector('dialog[open]'));
    note('V02 edges choosing the current page closes the menu', (await state(small)).path === '/privacy' && (await state(small)).dialog === null);
    // The menu entry carries only what belongs to it: nothing else that was in the entry is copied.
    await small.goto('about:blank'); await small.goto(origin + '/privacy');
    await small.evaluate(() => history.replaceState({ extra: 'from elsewhere' }, ''));
    await small.getByRole('button', { name: 'Menu' }).tap();
    await small.locator('dialog.menu[open]').waitFor();
    note('V02 edges the menu entry copies no other field', (await small.evaluate(() => JSON.stringify(history.state))) === '{"menu":true}', await small.evaluate(() => JSON.stringify(history.state)));
    await small.goBack();
    // The menu is not restored by a reload.
    await small.goto('about:blank'); await small.goto(origin + '/privacy');
    await small.getByRole('button', { name: 'Menu' }).tap();
    await small.locator('dialog.menu[open]').waitFor();
    await small.reload();
    await small.getByRole('heading', { name: 'Where your data goes.' }).waitFor();
    note('V02 edges a reload starts with the menu closed', await small.evaluate(() => !document.querySelector('dialog[open]')));
  } finally { await phone.close(); }
}

// ---- V01 again at real 200% Page zoom, set through Chrome's own settings page, as in A01 ----------------------------------
async function zoomPass() {
  for (const mode of ['fonts', 'fallback']) for (const size of sizes) {
    serveFonts = mode === 'fonts';
    const context = await chromium.launchPersistentContext('', { viewport: { width: size.width, height: size.height }, hasTouch: size.touch, channel: 'chromium', executablePath: chromePath });
    try {
      const page = context.pages()[0] ?? await context.newPage();
      await page.goto('chrome://settings/appearance');
      const control = page.getByRole('combobox', { name: 'Page zoom' });
      await control.selectOption({ label: '200%' });
      await page.goto(origin + '/app');
      const viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
      note(`V01 zoom ${mode} ${size.name} is real 200% zoom`, viewport[0] === size.width / 2 && viewport[2] === 2, JSON.stringify(viewport));
      for (const [name, setup] of [
        ['app-entry', async () => { await openApp(page); }],
        ['chapter', async () => { await openChapter(page, 1); }],
        ['day-dialog', async () => { await openChapter(page, 1); await page.locator('.cell').nth(2).click(); await page.locator('dialog.day[open]').waitFor(); }],
        ['menu', async () => { await page.goto(origin + '/'); await page.getByRole('button', { name: 'Menu' }).click(); await page.locator('dialog.menu[open]').waitFor(); }]
      ]) {
        await setup();
        const problems = await page.evaluate(layoutProblems, true);
        note(`V01 zoom ${mode} ${size.name} ${name}`, problems.length === 0, problems.join('; '));
        if (captureDir && mode === 'fonts' && size.name !== 'small-phone-320x568') await capture(page, `zoom200-${size.name}-${name}`);
        // At zoom the page may scroll, but every control must be reachable by scrolling: inside the document, not left of its start.
        const unreachable = await page.evaluate(() => {
          const modal = document.querySelector('dialog[open]');
          return [...document.querySelectorAll('a, button')].filter(el => {
            const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
            if (r.width === 0 || s.visibility === 'hidden' || el.classList.contains('skip')) return false;
            if (modal ? !modal.contains(el) : el.closest('dialog')) return false;
            const fixed = !!el.closest('dialog');
            return fixed ? r.left < -1 || r.right > innerWidth + 1 : r.left + scrollX < -1;
          }).map(el => el.innerText.trim());
        });
        note(`V01 zoom ${mode} ${size.name} ${name} controls off the left edge`, unreachable.length === 0, unreachable.join());
      }
    } finally { await context.close(); }
  }
  serveFonts = true;
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  if (!only || only === 'layout') await layoutMatrix(browser);
  if (!only || only === 'flows') { await flows(browser); await edges(browser); }
  if (!only || only === 'zoom') await zoomPass();
  note('only this origin was requested', external.length === 0, external.join(', '));
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
  rmSync(out, { recursive: true, force: true });
}
if (failures.length) { console.error(`FAIL (${failures.length}):\n - ` + failures.join('\n - ')); process.exit(1); }
console.log('PASS: V01 layout (3 sizes x fonts, fallback fonts, reduced motion, 200% zoom) and V02 navigation (keyboard, touch, Back, Escape, reload, forged handle, titles and URLs, audio root) in real Chrome.');
