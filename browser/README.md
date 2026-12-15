# Loopfolio browser build

Run these commands from the repository root with Node 24 and the existing project dependencies. On Windows, use npx.cmd if PowerShell blocks npx.ps1.

## Run locally

```sh
npx --no-install vite --config browser/vite.config.ts --port 5182 --strictPort
```

Open http://127.0.0.1:5182 or go directly to http://127.0.0.1:5182/app. An unknown route shows a link back home.

## Check and preview the build

```sh
npx --no-install tsc -p browser
node --test browser/tests/*.test.mjs
npx --no-install vite build --config browser/vite.config.ts
npx --no-install vite preview --config browser/vite.config.ts --port 4182 --strictPort
```

Open http://127.0.0.1:4182 and http://127.0.0.1:4182/app. The production files go to local/loopfolio-browser/site. The development cache goes to local/loopfolio-browser/cache. Both servers bind to loopback.

The shell ships HTML, JavaScript and CSS. The build rejects Node built-ins, client imports outside the browser source and dependencies, remote module imports, and unapproved asset output. The build disables Vite's public directory.

## Read contract (A04)

`src/contracts` defines the typed requests, replies and problems for session and period reads. `src/readers/fixture.ts` answers from plain in-memory data. `src/readers/guard.ts` wraps any source: it checks input and replies, shares identical reads, drops failed reads so a retry works, and ignores replies from another account, session, generation or request. Nothing here uses the network, a Node built-in or the DOM. Nothing imports these files yet, so the production bundle does not contain them.

```sh
node --test browser/tests/contracts/reads.test.ts
npx --no-install tsc --noEmit -p browser/tests/contracts
```

`tests/contracts/adapter.ts` is test-only. It reads the local Analytics class (Node and SQLite) into plain data. Never import it from `src`.

## Navigation shell (B01)

`src/shell` holds the routes, the router and the pages. The five public URLs are `/`, `/demo`, `/how-it-works`, `/soundtrack` and `/privacy`. The private shell is `/app`. It is one document, so the audio root (`#audio-root`, outside the page outlet) is never rebuilt on a move. `src/ui` holds the header, the dialog primitive and the styles.

Inside `/app` a move is a local place with an opaque handle in the history entry. The place itself lives in memory (`src/shell/places.ts`). A reload or an expired handle shows a safe entry. The address bar and the page title never hold anything about an account. The chapters in the shell are synthetic test content.

The fonts are not bundled (their licence forbids redistribution through the repository). The build leaves `/fonts/*.woff2` as run-time URLs, and the page reads well in the fallback stack without them.

```sh
node --test browser/tests/navigation/places.test.ts
LOOPFOLIO_CHROME=<chrome.exe> LOOPFOLIO_PLAYWRIGHT=<folder with node_modules/playwright> node browser/tests/navigation/chrome.mjs
```

`chrome.mjs` is the V01 and V02 check in real Chrome: three sizes with real fonts, fallback fonts and reduced motion; real 200% page zoom; keyboard, touch, Back, Escape, reload, forged handles, titles and URLs, and the audio root. Set `LOOPFOLIO_CAPTURE_DIR` to save screenshots and `LOOPFOLIO_ONLY=layout|flows|zoom` to run one part.

## Public entrance (B02)

`src/public` holds the home page, `/how-it-works`, `/privacy` and the self-contained `/demo` sample. They use the fictional 2025 year copied from `demo/year.ts` (the landing data test keeps the copy equal and asserts the published counts). The sleeve, spiral and calendar strip come from the same demo drawings and data. Connection actions stay hidden until a real connection is tested. The shell's single document and `#audio-root` keep a chosen track across public moves; the landing Chrome check proves this with a test-double node because no track chooser exists yet.

```sh
node --test browser/tests/landing/data.test.ts
LOOPFOLIO_CHROME=<chrome.exe> LOOPFOLIO_PLAYWRIGHT=<folder with node_modules/playwright> node browser/tests/landing/chrome.mjs
```

`chrome.mjs` checks one activation to a verified fictional fact, keyboard and reduced motion, the calendar dialog, every public link on direct load, no external request, storage or fake sign-in, and real 200% zoom. Set `LOOPFOLIO_CAPTURE_DIR` to save screenshots and `LOOPFOLIO_ONLY=layout|flows|zoom` to run one part.
