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
