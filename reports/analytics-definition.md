# Engineering activity analytics

## Query interface

Import `openAnalytics` from `src/analytics/index.ts` to read the local history database in read-only mode. Use `new Analytics(db, accountId)` for an existing SQLite connection. The engine loads a consistent SQLite read snapshot and supports repeated queries against it. Open a new instance after a collector refresh to query the updated store. A multi-account database requires an explicit account ID.

```ts
import { openAnalytics } from './src/analytics/index.ts';

const analytics = openAnalytics();
const lifetime = analytics.allTime();
const years = analytics.years();
const year = analytics.year(2025);
const month = analytics.month(2025, 10);
const day = analytics.day('2025-10-15');
const rankings = analytics.repositories();
const repository = rankings.mostActive[0] && analytics.repository(rankings.mostActive[0].id);
const comparison = analytics.compareYears(2025, 2026);
```

## Counting and coverage

The engine uses the latest sync run for the account and includes retained repository memberships from earlier runs of that account. Record timestamps are bounded by the selected run's inclusive UTC cutoff. The underlying SQLite tables retain records and metadata across refreshes. Reporting therefore describes the retained store as observed at query time. Collection can miss deleted or inaccessible objects, changes in identity mapping, and indexed search results outside the collector's reach. [SQLite schema](../migrations/001_initial.sql) · [Stage 2 audit](data-integrity-audit.md)

The native calendar uses GitHub's dates and contribution rules. Repository records use dates in the archive's time zone (`settings.time_zone`). A UTC instant at 23:30 falls on the following local date. Native calendar counts and repository record counts are independent totals. Their difference has no interpretation as a missing record count. Restricted calendar activity can contribute to every native calendar metric while withholding record identities. Archives created before migration 005 use Africa/Lagos. [Calendar reconciliation](reconciliation-report.md)

| Coverage field | Reproducible rule and source |
| --- | --- |
| Run, cutoff, state and temporal windows | Read the latest account run by `sync_runs.id`. Each period has inclusive civil dates. Use the cutoff's UTC date for the calendar and its date in the archive's time zone (`settings.time_zone`) for records. A window reaching the cutoff date is partial. A window beyond the cutoff or before the reporting range is unobserved. A complete temporal window still requires checking source coverage. |
| Calendar discovery and verification | Match the latest run's successful `years` checkpoint count to its planned calendar years. For each stored year, match `calendar_years.observed_utc` to the cutoff of an account run with a successful calendar checkpoint for that year. Recheck the contiguous native date keys and matching totals in `calendar_entries`. A year still backed by an earlier successful checkpoint retains its original observation cutoff. |
| Calendar coverage per result | Show requested dates, dates checked, dates observed only through a partial day, the last observed date and the observation cutoff for each included year. Status is verified when every requested day is present and complete, partial when some dates or time within a date are missing, and unavailable when there are no verified day rows. The lifetime calendar's expected range runs from January 1 of the account creation year or earliest verified calendar year, whichever is earlier, through the native cutoff date. |
| Repository discovery | Match the account's latest inventory, years, three search scopes, calendar and dispatched repository checkpoints. Require successfully exhausted pages with matching coverage evidence, an empty cursor, and valid checkpoint counts. A potentially capped profile repository discovery makes this coverage partial. `run_repositories` supplies current membership and repositories retained from earlier runs. |
| Commit collection scope | Require successful branch enumeration and successful planned commit-head walks per repository, including valid cached heads. The verified source scope covers the collector's GitHub-linked primary-author filter and enumerated branch heads. Retained account-linked SHAs may also survive from earlier walks. Tag-only, local-only, unreachable and unlinked commits remain outside that coverage. |
| Co-author collection scope | Require successful branch enumeration and an exhausted co-author history walk for each pinned head. Scan each history without an author filter and inspect GitHub-linked accounts in the paginated `Commit.authors` connection. The first entry is the Git author. Only additional credits linked to the selected account qualify. The check uses its own checkpoints, and a successful identical-head scan can be reused. Partial coverage means a reported count is a lower bound on observed credits. [GitHub commit schema](https://docs.github.com/en/graphql/reference/commits#commit) |
| PR and issue collection scope | Require a successful exhaustive endpoint checkpoint or a chain from an exhaustive scan through successful incremental refresh windows. Validate each window against the preceding proven cutoff with its two-day overlap. A zero-update window can accompany a positive retained count. |
| Review and release collection scope | Require verified PR coverage and a successful review checkpoint for each retained PR created by the cutoff. Require an exhausted release endpoint for release coverage. Repository-level results use the repository's own checkpoints. |
| Record coverage status | Verified means every scoped repository has proven collection for the activity kind and the applicable discovery scope succeeded. Partial means some repositories have verified coverage and the overall scope falls short. Unavailable means coverage could not be established for any repository. Observed record counts remain visible in all cases, including retained records from repositories absent in the latest run. Interpret zero as zero observed in the reported scope. |

## Native calendar metrics

All formulas operate on verified `calendar_entries` rows in the requested native date range. Missing dates remain unknown. When present, partial-day rows contribute their observed count. A period without any verified dates exposes null count and activity metrics.

| Metric | Calculation |
| --- | --- |
| Daily contribution count | Return the stored native count for the requested date. A verified zero is distinct from an unavailable count. |
| Calendar contributions | Sum the daily counts over the period. |
| Active days and active months | Count dates with positive counts. Count distinct `YYYY-MM` values among those dates. |
| Most active month | Sum counts by month and select the highest total. Break ties by earliest month. |
| Most active weekday | Sum counts by weekday and select the highest total. Use Sunday as 0 through Saturday as 6 and break ties by the lower weekday number. The seven totals are available for pattern comparisons. |
| Most active day | Select the highest positive daily count. Break ties by earliest date. |
| Longest contribution streak | Find the longest sequence of consecutive positive dates, bounded by the query dates. Zero or missing dates break a streak. Break ties by earliest start. A lifetime streak may cross a year boundary. |
| Average per active day | Divide the contribution sum by active days. Return null when there are zero active days. |
| Native activity range | Earliest and latest observed positive native dates. |

## Underlying activity and attribution

The six activity categories sum to `totalRecords`. The supplemental committer count can overlap either authorship count. The daily query exposes stable IDs, linked repository IDs, source timestamps and `github_linked_account_id` attribution confidence for records with an exact matching account ID. This confidence applies to the specified role. Calendar credit for individual records remains unknown.

| Metric | Source and calculation |
| --- | --- |
| Primary-authored commits | Count distinct `commits.sha` with `author_id` equal to the account ID and at least one scoped `repository_commits` link. Group by `lagos_date` from `authored_utc`. A SHA linked to multiple repositories counts once at account level. |
| Co-authored commits | Count distinct SHAs linked to the account in `coauthor_repository_commits`, dated by the same commit author's timestamp. A SHA with both primary and co-author evidence is counted in the primary category. `coauthoredCommits` is qualified by its own source coverage, including an unavailable state on databases that have yet to collect co-authorship. |
| Contributed commits | The union of observed primary-authored and co-authored SHAs. These counts and their role breakdowns are available for daily, monthly, yearly, repository and lifetime periods. |
| Commits as committer | Count distinct in-scope SHAs with matching `committer_id` by the date of `committed_utc` in the archive's time zone. This count covers observed committer records in the stored authorship data. |
| Undated commits | Keep linked commits with a missing role timestamp in the corresponding lifetime role total and show the separate undated count. Dated periods, observed ranges and date rankings require a timestamp. |
| Pull requests | Count distinct `pull_requests.node_id` with account `author_id`, dated by `created_utc` and its saved date in the archive's time zone. |
| Reviews | Count distinct `reviews.node_id` with account `reviewer_id`, excluding pending reviews. Use `submitted_utc` and its saved date in the archive's time zone. Use the parent PR for repository membership. |
| Issues | Count distinct `issues.node_id` with account `author_id`, dated by issue creation. The collector separates PRs from issues. |
| Releases | Count distinct `releases.node_id` with account `author_id`, a publication timestamp and `draft=0`. Published prereleases qualify. Use the saved publication date in the archive's time zone. |
| Underlying activity range | Select the earliest and latest source UTC timestamp across the six activity categories. Compare instants chronologically, preserving the source timestamp strings. |
| Daily repositories involved | Take the distinct repository IDs across primary-authored and co-authored commits, supplemental commits as committer, PRs, reviews, issues and releases. The period repository distribution uses authorship roles for commits. |

## Repository and language metrics

| Metric | Calculation and source |
| --- | --- |
| Repositories contributed to | Count distinct repository IDs with at least one activity record in the six categories. Daily and yearly scope follows each record's stored date in the archive's time zone. |
| Most active repositories and distributions | Count records per repository. A shared SHA contributes one membership to each linked repository. Record share divides each repository's count by the sum of repository membership counts. Commit share uses combined authorship memberships and is null without commits. Rank by observed record count descending, then repository ID ascending. |
| Repository activity by year | Apply the same membership rules within each year of the archive's time zone. The lifetime counts can also include undated commits. Each year carries its temporal window and the repository result carries source coverage. |
| First and latest activity and longest history | Compute the first and last timestamps of records in the six activity categories per repository. Rank by the inclusive number of civil days from first to latest in the archive's time zone. Break ties by record count descending, then repository ID ascending. Repositories with no dated activity record have no span. |
| Ownership and visibility | Read the retained repository name, owner ID, owner kind and visibility from `repositories`. Direct ownership matches the account ID. Use the last run membership and latest-run flag to establish when the repository was last in scope. Historical ownership and visibility snapshots are unavailable. |
| Language bytes and shares | For a period, take each repository with activity once. For a repository query, use that repository. Sum `repository_languages.bytes` by language and divide by total observed bytes. Require a verified latest-run languages checkpoint and matching in-window row count and timestamps. A successful empty snapshot contributes zero bytes. An absent snapshot is excluded and reduces coverage. Show the count of included snapshots and their observation UTC range. Shares are null when their denominator is zero. |

Language measures current repository code composition. Historical queries describe the latest verified snapshots of the repositories active during the selected period. Historical language snapshots are unavailable, so the data supports comparing repository cohorts by language composition. It provides no measure of coding effort, historical bytes or per-commit language.

## Year-over-year metrics

Compare earlier and later years in chronological order. Full-year comparisons require both nominal years to have ended before the cutoff day in both date systems. For a partial later year, use January 1 through the same month and day in both years, ending at the latest full date available on both clocks. If the shared end date would be February 29 in a non-leap year, end both on February 28. A leap day can fall inside one matched window. The result carries both date ranges. Comparisons are unavailable when the later year has no completed day or the earlier year predates calendar reporting.

| Metric | Calculation and qualification |
| --- | --- |
| Changes in activity | Subtract earlier observed per-kind record counts from later observed counts over the compared windows. Retain each period's collection qualifications. |
| Changes in contribution patterns | Subtract earlier native totals, active day and month counts, weekday totals, longest streak length and average per active day from later values. Return calendar deltas only with complete verified calendar dates in both periods. The average delta requires active days in both. |
| Repository focus and project trends | Compare membership counts and shares for the union of repositories in the two windows. Emerging means zero observed records earlier and positive records later. Declining means a lower observed count later. Increasing and unchanged describe the other observed outcomes. Trends describe the records in scope. |
| Changes in language composition | Subtract earlier byte share from later byte share using the latest verified snapshots for both repository cohorts. Report deltas only when both sets have full snapshot coverage and positive byte totals. A language absent from a fully covered cohort has share zero. |

## Code composition

Code composition reports lines changed per language and the frameworks of the repositories you worked in. It reads `commit_line_stats`, `commit_file_lines` and the three snapshot tables. The engine classifies each commit once when it loads. Say "lines changed in your commits". Do not say "lines of code you wrote". A rewrite of 100 lines counts 200 changed lines. [Specification](code-composition-spec.md), [implementation](../src/analytics/composition.ts), [tests](../test/analytics-composition.test.ts)

### Scope

- **In scope:** your primary-author commits with an `authoredDate` (the archive's time zone) in the period. Undated commits are left out. All-time scope holds every dated commit.
- **Merge commits** (`parents` greater than 1) are left out and counted in `commits.merges`. They are not part of `inScope`.
- **Co-authored commits** (you are a co-author and not the primary author) are counted in `coauthored`. Their counted lines never enter `lines`.
- **Repository of a commit:** `commit_line_stats.repository_id`, else the first repository ID of the commit.

### Rules version 2

The engine applies these rules in order to each file of a commit. Only stored columns are used, so a change needs no re-fetch.

1. The stored v1 reason wins: `lockfile`, `vendored`, `build_output`, `generated` or `data`.
2. A file key that is a number (`.10`) or one of `.kml`, `.kmz`, `.log`, `.geojson`, `.map`, `.lst` is `data`.
3. A commit is a **bulk import** when its remaining files include 100 or more with `file_status` `added`, or add and delete 50,000 or more lines. All its remaining files become `bulk_import`.
4. A file with `file_status` `added` and more than 3,000 added lines is `large_added_file`.
5. Every other file is counted. Its language comes from the file key.

The constants are `BULK_FILES = 100`, `BULK_LINES = 50000` and `LARGE_FILE_LINES = 3000`.

### Fields of `CodeComposition`

| Field | Definition |
| --- | --- |
| `rulesVersion` | Always 2. |
| `status` | `verified`: every in-scope commit has `VERIFIED` line data. `partial`: some do not. `unavailable`: the tables are missing, or no in-scope commit has `VERIFIED` or `PARTIAL` data. A period with no in-scope commit is `verified` when the tables exist. |
| `commits.inScope` | Primary-author non-merge commits in the period. |
| `commits.measured` | In-scope commits with a `VERIFIED` row. |
| `commits.partial` | In-scope commits with a `PARTIAL` row (`STATS_MISMATCH`). Their files and unattributed lines count. |
| `commits.unavailable` | In-scope commits with an `UNAVAILABLE` row. They add no lines. |
| `commits.missing` | In-scope commits with no row. `inScope` equals `measured + partial + unavailable + missing`. |
| `commits.merges` | Merge commits by you in the period. |
| `commits.bulkImports` | In-scope commits that rule 3 marks as bulk imports. They are also in the other counts. |
| `lines` | Added, deleted and changed lines of counted files. Changed is added plus deleted. |
| `excluded` | Lines per exclusion reason. Unattributed lines of a bulk import go to `bulk_import`. |
| `unattributed` | GitHub commit total minus the lines of all listed files, never below 0, outside bulk imports. GitHub does not list oversized files. |
| `coauthored` | `commits`: co-author credits in the period. `changed`: their counted lines. |
| `languages` | Counted lines per language, sorted by changed lines. `share` is changed lines divided by `lines.changed`. It is `null` when nothing was counted. |
| `repositories` | Commits and counted lines per repository, sorted by changed lines. `topLanguage` is the programming language with most counted lines, else `null`. |
| `frameworks` | For each catalogue framework present in the snapshot of repository R and year Y of the archive's time zone of an in-scope non-merge commit: the repositories, the commits, their counted lines, first and last year, and the distinct version specs. Bulk imports add commits and no lines. Sorted by commits, then lines. This is repository-year exposure, not proof that a commit touched the framework. |
| `runtimes` | Runtime labels from the scoped snapshots with their platform, repositories, first and last year. |
| `upgrades` | Changes between consecutive snapshot years of one repository, for repositories with an in-scope commit, whose later year is in the period. See below. |
| `frameworkCoverage` | `scoped`: distinct repository-years of in-scope commits. `snapshots`: scoped pairs with a `VERIFIED` or `PARTIAL` snapshot. `status` is `verified` when every scoped pair is `VERIFIED`, `unavailable` when none has a snapshot or the snapshot tables are missing, else `partial`. |

### Upgrades

The engine compares each snapshot year of a repository with the next stored snapshot year.

- **Runtime:** per platform, when labels appear and other labels disappear, one upgrade lists the removed labels as `from` and the added labels as `to`.
- **Framework:** for a framework present in both years, when the highest major version of its version specs differs, one upgrade reads `{name} {major}`.
- **Xamarin to .NET MAUI:** when the earlier year has `xamarin-forms` or `xamarin`, and the later year has `maui` and no `xamarin-forms`, one framework upgrade reads `Xamarin.Forms` (or `Xamarin`) to `.NET MAUI`.

### Per-commit and per-repository views

`commitLines(date)` returns one `CommitLines` per authored or co-authored commit of that day in the archive's time zone. `status` is `missing` when no row exists. `repositoryComposition(id)` returns the total, one `CodeComposition` per year with commits, and the stored snapshots. It returns `null` for an unknown repository.

## Verification

Run `npm.cmd test`, `npm.cmd run typecheck` and `npm.cmd run validate` from the project directory. The analytics fixtures cover shared SHAs, author and committer timestamps, undated commits, stable actor IDs, release publication, independent calendar and record dates, leap-day and streak calculations, repository and language rankings, incomplete periods and missing evidence. [Analytics tests](../test/analytics.test.ts)
