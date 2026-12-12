# GitHub Wrapped

A local, private "year in review" for your GitHub history. It has stories for each year and all time, an explorer, share images and a languages-and-frameworks view. Everything runs on your computer.

![The 2026 story opening, with a year calendar and contribution count](docs/screenshots/story-opening.jpg)
![The busiest month in the 2026 story](docs/screenshots/story-month.jpg)
![The calendar explorer with a day detail panel](docs/screenshots/calendar-day.jpg)
![The languages and frameworks view](docs/screenshots/stack.jpg)
![The 2026 story on a phone](docs/screenshots/phone-story.jpg)
![A share image for 2026](docs/screenshots/share-2026.png)

Screenshots from the author's own archive. Private repository names are replaced.

## Run it in your browser (no install)

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/SholaWilliams/wrapped-for-github?quickstart=1)

1. Click the button, then **Create codespace**. Setup takes a minute or two.
2. A GitHub page opens. Paste the code shown in the terminal and press **Authorize**. To include an organisation's private repositories, press **Grant** next to it. Some organisations need an owner's approval. To include an organisation's private repositories, press **Grant** next to it. Some organisations need an owner's approval.
3. Wait for the sync. Your Wrapped opens in a new tab.

If nothing starts, open the terminal and run `npm run codespace`.

Days are counted in UTC. To use your own time zone, add a Codespaces secret named `WRAPPED_TIME_ZONE` (for example `Africa/Lagos`) at <https://github.com/settings/codespaces>, give it access to this repository, and do this before you create the codespace. The zone is fixed after the first sync.

- The codespace is a computer on GitHub's cloud, in your own GitHub account. Your history is stored there, not on your device, and it never reaches this project. To keep everything on your own computer, use the local setup below.
- Signing in gives the codespace the same access as the GitHub CLI on your computer, which includes write access to your repositories. Nothing in this project writes to GitHub.
- The Wrapped tab is private to you. Do not make port 4319 public: anyone with the link could see your private repository names.
- Codespaces use your account's free monthly hours. When you are done, delete the codespace at <https://github.com/codespaces>. That removes your data and the sign-in. By default, GitHub deletes a stopped codespace after 30 days.
- The codespace uses fallback fonts. The font licence does not allow them in the repository.

To run it on your own computer instead, follow the steps below.

## Requirements

- Node.js 24 or later.
- The GitHub CLI (`gh`), signed in with `gh auth login`.
- Windows, macOS or Linux.

## Setup

1. Install the dependencies:

   ```
   npm ci
   ```

2. Download the two fonts from Fontshare: [Panchang](https://www.fontshare.com/fonts/panchang) and [Switzer](https://www.fontshare.com/fonts/switzer). Copy `Panchang-Bold.woff2`, `Switzer-Regular.woff2` and `Switzer-Medium.woff2` from the download's web font folder into `web/public/fonts/`. The Fontshare licence does not allow redistribution, so the font files stay out of this repository. Without them the app uses fallback fonts and still works.

3. Optional: set the time zone before the first sync. Records are counted on civil dates in one time zone per archive. If you do not set it, the computer's own time zone is used.

   ```
   # PowerShell
   $env:WRAPPED_TIME_ZONE='Europe/London'

   # macOS and Linux
   export WRAPPED_TIME_ZONE=Europe/London
   ```

   The zone is fixed after the first sync. To change it later, start a new `data/` folder and sync again.

## First sync

```
npm run sync
npm run sync -- --coauthors
npm run sync -- --composition
```

A full history can take ten minutes or more. If a sync is interrupted, run the same command again to resume it. The `--coauthors` pass adds co-author credits. The `--composition` pass measures the lines in your commits for the languages-and-frameworks view; run it after the main sync before you open that view.

## Use it

```
npm run build:web
npm run serve
```

Open <http://127.0.0.1:4319>. Add `--port N` to `npm run serve` to use another port. The server reloads by itself after a sync.

## Keep it current

- Windows: run `scripts/register-sync-task.ps1`. It registers a daily sync at 03:00 while you are logged on. The script also explains how to remove the task.
- macOS and Linux: add this cron line:

  ```
  0 3 * * * cd /path/to/project && node src/cli.ts && node src/cli.ts --composition
  ```

## Privacy

- Data stays in `data/history.sqlite`. The server listens on 127.0.0.1 only.
- No code, diffs or commit messages are stored. File paths are reduced to extensions.
- Share images leave out private repository names unless you tick the box.
- Never commit `data/`.

## How the numbers work

See [the analytics definitions](reports/analytics-definition.md). GitHub contributions use GitHub's own dates. Records use the archive's time zone.

## Development

```
npm test
npm run typecheck
npm run dev:web
```

Run `node scripts/check-public-tree.mjs` before a commit. It fails when a staged file holds a private repository name, email address or GitHub token.

## Licence

MIT. See [LICENSE](LICENSE).

## Sync details

The sync discovers the current account, repositories and calendar years, then imports repository and contribution records into `data/history.sqlite`. A completed run can be refreshed with the same command. If interrupted, run the same command to resume the unfinished run. The run ID, original cutoff and committed cursors are retained in SQLite. A single writer lock is released automatically when the process exits.

Each new run fetches calendars, repository metadata, branches and languages again. Completed commit walks are reused for identical repository and branch-head SHAs. PR and issue refreshes use the previous successful cutoff with a two-day overlap. Reviews on older PRs and releases are checked again. Idempotent upserts preserve one record per stable source identity.

Use `npm run sync -- --pages 10` to yield after ten logical page operations. A GraphQL operation can cover several review pages. Retries can send additional requests. Next-page checkpoints and data updates share one transaction. An exited partial run returns code 2 and can be retried with the same command. Add `--refresh` to start a new discovery pass after a partial run. Terminal access and search gaps are recorded and checked again in the next run.

After the main sync, run `npm run sync -- --coauthors` to collect co-author credits from the latest run's pinned branch heads. This uses GitHub's complete author list for each commit and saves only credits linked to your account. The pass has its own checkpoints. Rerun the command to resume, or add `--pages 100` to process a batch of history pages. A later sync can reuse completed co-author checks for identical repository and head pairs.

The collector records the scope and outcome of each source walk and exports aggregate run and coverage results to `reports/coverage-manifest.json`. GitHub calendar dates remain as returned. Repository records retain UTC timestamps and derive dates in the archive's time zone for local reporting. A successful empty query applies to that source and scope. Restricted calendar activity stays separate from repository counts.

The SQLite database, its sidecars and reports are ignored by Git. The collector runs through `gh api` using its existing account and keeps credential handling inside GitHub CLI. The database contains private repository metadata. Keep it on the local machine. Repository names, source payloads and command diagnostics are excluded from console logs and the JSON manifest. No server runs during import.

Coverage is bounded by visible branch heads, account-linked authorship, surviving objects and repository permissions. The collector retains earlier observations when upstream objects disappear. Analytics uses run membership and timestamps to distinguish observed repositories from ones accessible in the latest sync. The collector keeps PR and issue titles locally and omits code, diffs, commit messages, bodies, emails and review text. Git tags, local-only refs and unlinked credits remain outside collection coverage.
