import assert from 'node:assert/strict';
import test from 'node:test';
import { Analytics } from '../src/analytics/index.ts';
import { lagosDate, openStore, upsert } from '../src/store.ts';

const cutoff = '2025-03-03T23:15:00.000Z';
const baselineCutoff = '2025-01-01T10:00:00.000Z';
const snapshotUtc = '2025-03-03T23:16:00.000Z';
const midnight = '2023-12-31T23:30:00Z';

function fixture(t: { after: (fn: () => void) => void }) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  db.exec(`
    INSERT INTO contributors(id,login,kind) VALUES (1,'account','User'),(2,'other','User'),(3,'org','Organization');
    INSERT INTO accounts VALUES (1,'2023-01-01T00:00:00Z');
    INSERT INTO sync_runs VALUES (1,1,'${baselineCutoff}','2025-01-01T10:01:00Z','complete'),
      (2,1,'${cutoff}','${snapshotUtc}','complete');
    INSERT INTO repositories VALUES
      (10,'r10',1,'account/first','PRIVATE','User','main',0,0,'2023-01-01','2025-01-01',NULL),
      (20,'r20',3,'org/shared','PUBLIC','Organization','main',0,1,'2023-01-01','2025-01-01',NULL),
      (30,'r30',1,'account/new','PRIVATE','User','main',0,0,'2025-01-01','2025-01-01',NULL);
    INSERT INTO run_repositories VALUES (1,10),(1,20),(2,10),(2,20),(2,30);
  `);
  function checkpoint(kind: string, records: number, repo: number | null = null, scope = '', detail = 'SOURCE_EXHAUSTED', run = 2) {
    const status = records ? 'VERIFIED' : 'ZERO_ACTIVITY';
    const result = db.prepare(`INSERT INTO pagination_checkpoints(run_id,repository_id,kind,scope,status,done,records,pages)
      VALUES (?,?,?,?,?,1,?,1)`).run(run, repo, kind, scope, status, records);
    db.prepare('INSERT INTO coverage_records VALUES (?,?,?,?)').run(result.lastInsertRowid, snapshotUtc, status, detail);
  }
  function calendar(year: number, counts: Record<string, number>, observed = cutoff, run = 2) {
    const start = Date.parse(`${year}-01-01`);
    const end = Math.min(Date.parse(`${year}-12-31`), Date.parse(observed.slice(0, 10)));
    db.prepare('INSERT INTO calendar_years VALUES (?,?,?,?,0,0,0,0,0,0)')
      .run(1, year, observed, Object.values(counts).reduce((total, count) => total + count, 0));
    const add = db.prepare('INSERT INTO calendar_entries VALUES (?,?,?,?)');
    let days = 0;
    for (let time = start; time <= end; time += 86_400_000) {
      const date = new Date(time).toISOString().slice(0, 10);
      add.run(1, year, date, counts[date.slice(5)] ?? 0);
      days++;
    }
    checkpoint('calendar', days, null, String(year), 'SOURCE_EXHAUSTED', run);
  }
  checkpoint('inventory', 3);
  checkpoint('years', 3);
  for (const scope of ['is:pr author:VIEWER','is:issue author:VIEWER','is:pr reviewed-by:VIEWER']) checkpoint('search', 0, null, scope);
  calendar(2023, { '12-31': 4 });
  calendar(2024, { '01-01': 4, '01-02': 4, '01-03': 1, '02-29': 3, '03-01': 3 });
  calendar(2025, { '01-01': 2, '01-02': 3, '03-02': 4, '03-03': 7 });
  for (const [repo, language, bytes] of [[10, 'TypeScript', 100], [20, 'TypeScript', 100], [30, 'Rust', 200]] as const) {
    checkpoint('branches', 2, repo);
    checkpoint('commits', 1, repo, 'head');
    if (repo === 10) {
      checkpoint('pull_requests', 1, repo, '', 'SOURCE_EXHAUSTED', 1);
      checkpoint('pull_requests', 0, repo, '', 'UPDATED_WINDOW_FROM_2024-12-30T10:00:00.000Z');
    } else checkpoint('pull_requests', repo === 20 ? 1 : 0, repo);
    checkpoint('issues', repo === 10 ? 1 : 0, repo);
    checkpoint('releases', repo === 10 ? 3 : 0, repo);
    checkpoint('languages', 1, repo);
    db.prepare('INSERT INTO repository_languages VALUES (?,?,?,?)').run(repo, language, bytes, snapshotUtc);
  }
  function commit(sha: string, repositories: number[], author: number | null, committer: number,
    authored: string | null, committed = authored) {
    db.prepare('INSERT INTO commits VALUES (?,?,?,?,?,?)').run(sha, author, committer, authored, committed, lagosDate(authored));
    for (const id of repositories) db.prepare('INSERT INTO repository_commits VALUES (?,?)').run(id, sha);
  }
  commit('shared', [10, 20], 1, 2, midnight);
  commit('shifted', [10], 1, 1, '2024-02-29T20:00:00Z', '2024-02-29T23:00:00Z');
  commit('committer-only', [20], 2, 1, '2024-03-01T19:00:00Z');
  commit('unknown-author', [10], null, 2, midnight);
  commit('undated', [10], 1, 1, null);
  commit('new', [30], 1, 1, '2025-03-02T12:00:00Z');
  commit('cutoff-day', [30], 1, 1, '2025-03-03T23:00:00.000Z');
  commit('after-cutoff', [30], 1, 1, '2025-03-03T23:15:00.001Z');
  for (const [id, repo, author] of [[100, 10, 1], [200, 20, 2]]) {
    upsert(db, 'pull_requests', ['id'], { id, node_id: 'pr' + id, repository_id: repo, number: 1, author_id: author,
      state: 'closed', title: 'Fixture', created_utc: midnight, updated_utc: midnight, lagos_date: lagosDate(midnight) });
    checkpoint('reviews', 1, repo, String(id));
  }
  db.prepare('INSERT INTO reviews VALUES (?,?,?,?,?,?)').run('review', 200, 1, 'APPROVED', midnight, lagosDate(midnight));
  db.prepare('INSERT INTO reviews VALUES (?,?,?,?,?,?)').run('pending', 100, 1, 'PENDING', midnight, lagosDate(midnight));
  db.prepare('INSERT INTO reviews VALUES (?,?,?,?,?,?)').run('other-review', 100, 2, 'APPROVED', midnight, lagosDate(midnight));
  upsert(db, 'issues', ['id'], { id: 300, node_id: 'issue', repository_id: 10, number: 2, author_id: 1,
    state: 'closed', title: 'Fixture', created_utc: midnight, updated_utc: midnight, lagos_date: lagosDate(midnight) });
  for (const [id, author, draft, stamp] of [[1, 1, 0, midnight], [2, 1, 1, midnight], [3, 1, 0, null], [4, null, 0, midnight]] as const) {
    db.prepare('INSERT INTO releases VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, 'release' + id, 10, author, 'tag' + id, draft, 1, '2023-12-01T00:00:00Z', stamp, lagosDate(stamp));
  }
  return { db, checkpoint };
}

test('counts attributed records, deduplicates SHAs, and qualifies calendar and commit roles', t => {
  const { db } = fixture(t);
  const analytics = new Analytics(db);
  const totals = analytics.allTime();
  assert.deepEqual(totals.activity, { authoredCommits: 5, coauthoredCommits: 0, contributedCommits: 5,
    pullRequests: 1, reviews: 1, issues: 1, releases: 1, totalRecords: 9 });
  assert.equal(totals.committedCommits, 5);
  assert.equal(totals.undatedAuthoredCommits, 1);
  assert.equal(totals.undatedCommittedCommits, 1);
  assert.equal(totals.coverage.activity.coauthoredCommits.status, 'unavailable');
  assert.equal(totals.coverage.committedCommits, 'stored_authorship_records_only');
  assert.deepEqual(totals.commitsByYear.map(year => [year.year, year.authoredCommits]), [[2023, 0], [2024, 2], [2025, 2]]);
  assert.equal(totals.calendar.contributions, 35);
  assert.equal(totals.calendar.activeDays, 10);
  assert.equal(totals.calendar.partialDays, 1);
  assert.deepEqual(totals.calendar.activityRange, { start: '2023-12-31', end: '2025-03-03' });
  assert.deepEqual(totals.calendar.longestStreak, { start: '2023-12-31', end: '2024-01-03', days: 4 });
  assert.deepEqual(totals.activityRange, { firstUtc: midnight, latestUtc: '2025-03-03T23:00:00.000Z' });
  assert.equal(totals.repositoryCount, 3);
  assert.equal(totals.languages.totalBytes, 400);
  assert.deepEqual(totals.languages.languages, [
    { language: 'Rust', bytes: 200, share: 0.5 }, { language: 'TypeScript', bytes: 200, share: 0.5 }
  ]);
});

test('groups and ranks calendar activity across leap days, months and weekdays', t => {
  const { db } = fixture(t);
  const analytics = new Analytics(db);
  const year = analytics.year(2024);
  assert.equal(year.period.calendar.state, 'complete');
  assert.equal(year.calendar.verifiedDays, 366);
  assert.equal(year.calendar.activeDays, 5);
  assert.equal(year.calendar.activeMonths, 3);
  assert.equal(year.calendar.averagePerActiveDay, 3);
  assert.deepEqual(year.calendar.mostActiveMonth, { month: '2024-01', count: 9 });
  assert.deepEqual(year.calendar.mostActiveWeekday, { weekday: 1, count: 4 });
  assert.deepEqual(year.calendar.mostActiveDay, { date: '2024-01-01', count: 4 });
  assert.deepEqual(year.calendar.longestStreak, { start: '2024-01-01', end: '2024-01-03', days: 3 });
  assert.equal(analytics.month(2024, 2).calendar.expectedDays, 29);
  assert.equal(analytics.month(2024, 2).activity.authoredCommits, 1);
  assert.equal(analytics.month(2024, 2).committedCommits, 0);
  assert.equal(analytics.month(2025, 2).calendar.contributions, 0);
  assert.equal(analytics.month(2025, 2).calendar.averagePerActiveDay, null);
  assert.equal(analytics.month(2025, 3).period.records.state, 'partial');
  assert.equal(analytics.year(2025).period.calendar.state, 'partial');
  assert.throws(() => analytics.month(2024, 0), RangeError);
  assert.throws(() => analytics.day('2025-02-29'), RangeError);
});

test('exposes daily records and source timestamps with independent calendar coverage', t => {
  const { db } = fixture(t);
  const analytics = new Analytics(db);
  const day = analytics.day('2024-01-01');
  assert.equal(day.contributionCalendarCount, 4);
  assert.equal(day.activity.totalRecords, 5);
  assert.deepEqual(day.commits.map(commit => [commit.id, commit.repositoryIds, commit.authoredUtc, commit.attributionConfidence]),
    [['shared', [10, 20], midnight, 'github_linked_account_id']]);
  assert.equal(day.commits[0].isCommitter, false);
  assert.deepEqual(day.commitsAsCommitter, []);
  assert.deepEqual([day.pullRequests[0].id, day.reviews[0].id, day.issues[0].id, day.releases[0].id],
    ['pr100', 'review', 'issue', 'release1']);
  assert.deepEqual(day.reviews[0].repositoryIds, [20]);
  assert.equal(day.reviews[0].occurredUtc, midnight);
  assert.equal(analytics.day('2023-12-31').contributionCalendarCount, 4);
  assert.equal(analytics.day('2023-12-31').activity.totalRecords, 0);
  assert.deepEqual(analytics.day('2024-03-01').commitsAsCommitter.map(commit => commit.id), ['shifted', 'committer-only']);
  assert.deepEqual(analytics.day('2024-03-01').involvedRepositoryIds, [10, 20]);
  assert.equal(analytics.day('2024-03-01').activity.totalRecords, 0);
  assert.equal(analytics.day('2024-03-01').commitsAsCommitter[1].isPrimaryAuthor, false);
  assert.equal(analytics.day('2025-03-03').calendar.status, 'partial');
  assert.equal(analytics.day('2025-03-04').contributionCalendarCount, null);
  assert.deepEqual(analytics.day('2025-03-04').commits.map(commit => commit.id), ['cutoff-day']);
  assert.equal(analytics.day('2025-03-05').period.records.state, 'unobserved');
});

test('ranks repositories by membership activity and observed span, and returns ownership and current language snapshots', t => {
  const { db } = fixture(t);
  const analytics = new Analytics(db);
  const totals = analytics.allTime();
  assert.deepEqual(totals.repositories.map(repo => [repo.repositoryId, repo.counts.authoredCommits, repo.commitShare]),
    [[10, 3, 3 / 6], [20, 1, 1 / 6], [30, 2, 2 / 6]]);
  const rankings = analytics.repositories();
  assert.deepEqual(rankings.mostActive.map(repo => repo.id), [10, 20, 30]);
  assert.deepEqual(rankings.longestHistory.map(repo => repo.id), [10, 30, 20]);
  assert.equal(rankings.longestHistory[0].observedSpanDays, 60);
  const shared = analytics.repository(20)!;
  assert.equal(shared.ownerKind, 'Organization');
  assert.equal(shared.ownedByAccount, false);
  assert.equal(shared.visibility, 'PUBLIC');
  assert.equal(shared.activityByYear.find(year => year.year === 2024)?.counts.totalRecords, 2);
  assert.equal(shared.languages.historicalSnapshots, 'unavailable');
  assert.equal(shared.languages.languages[0].bytes, 100);
  assert.equal(analytics.repository(999), null);
});

test('compares full years and aligns YTD windows before classifying project, language and pattern changes', t => {
  const { db } = fixture(t);
  const analytics = new Analytics(db);
  const full = analytics.compareYears(2023, 2024);
  assert.equal(full.basis, 'full_years');
  assert.equal(full.changes?.calendar?.contributions, 11);
  const matched = analytics.compareYears(2024, 2025);
  assert.equal(matched.basis, 'matched_through_month_day');
  assert.equal(matched.earlier?.period.end, '2024-03-02');
  assert.equal(matched.later?.period.end, '2025-03-02');
  assert.equal(matched.changes?.activity.authoredCommits, -1);
  assert.equal(matched.changes?.calendar?.contributions, -6);
  assert.equal(matched.changes?.calendar?.longestStreakDays, -1);
  assert.deepEqual(matched.changes?.repositories.map(repo => [repo.repositoryId, repo.trend]),
    [[10, 'declining'], [20, 'declining'], [30, 'emerging']]);
  assert.deepEqual(matched.changes?.languageComposition, [
    { language: 'Rust', earlierShare: 0, laterShare: 1, shareChange: 1 },
    { language: 'TypeScript', earlierShare: 1, laterShare: 0, shareChange: -1 }
  ]);
  assert.equal(analytics.compareYears(2025, 2026).basis, 'unavailable');
});

test('preserves retained evidence and surfaces gaps, including unknown calendar dates and refresh-only zeroes', t => {
  const { db, checkpoint } = fixture(t);
  db.exec(`
    UPDATE sync_runs SET state='partial' WHERE id=2;
    DELETE FROM run_repositories WHERE run_id=2 AND repository_id=20;
    DELETE FROM calendar_entries WHERE github_date='2025-01-02';
    UPDATE calendar_years SET observed_utc='${baselineCutoff}' WHERE year=2024;
    DELETE FROM repository_languages WHERE repository_id=30;
    UPDATE coverage_records SET status='PARTIAL' WHERE checkpoint_id IN (
      SELECT id FROM pagination_checkpoints WHERE run_id=2 AND kind='inventory'
    );
  `);
  checkpoint('calendar', 366, null, '2024', 'SOURCE_EXHAUSTED', 1);
  let analytics = new Analytics(db);
  assert.equal(analytics.day('2025-01-02').contributionCalendarCount, null);
  assert.equal(analytics.year(2025).calendar.contributions, null);
  assert.equal(analytics.compareYears(2024, 2025).changes?.calendar, null);
  assert.deepEqual(analytics.year(2024).calendar.observations, [{ year: 2024, cutoffUtc: baselineCutoff }]);
  assert.equal(analytics.repository(20)?.inLatestRun, false);
  assert.equal(analytics.repository(20)?.counts.reviews, 1);
  assert.equal(analytics.allTime().coverage.activity.authoredCommits.status, 'partial');
  assert.equal(analytics.allTime().coverage.discoveryVerified, false);
  assert.equal(analytics.repository(10)?.coverage.activity.pullRequests.status, 'verified');
  assert.equal(analytics.repository(10)?.counts.pullRequests, 1);
  assert.equal(analytics.allTime().languages.status, 'partial');
  assert.equal(analytics.compareYears(2024, 2025).changes?.languageComposition, null);
  db.exec(`UPDATE coverage_records SET status='UNAVAILABLE' WHERE checkpoint_id IN (
    SELECT id FROM pagination_checkpoints WHERE run_id=1 AND kind='pull_requests' AND repository_id=10
  )`);
  analytics = new Analytics(db);
  assert.equal(analytics.repository(10)?.coverage.activity.pullRequests.status, 'unavailable');
  assert.equal(analytics.repository(10)?.counts.pullRequests, 1);
});

test('selects the account snapshot explicitly when multiple accounts share a database', t => {
  const { db } = fixture(t);
  db.exec(`
    INSERT INTO accounts VALUES (2,'2024-01-01T00:00:00Z');
    INSERT INTO sync_runs VALUES (3,2,'2025-04-01T00:00:00Z','2025-04-01T00:01:00Z','partial');
    INSERT INTO repositories VALUES
      (40,'r40',2,'other/only','PRIVATE','User','main',0,0,'2024-01-01','2025-01-01',NULL);
    INSERT INTO run_repositories VALUES (3,40);
    INSERT INTO commits VALUES
      ('outside-account-scope',1,1,'2024-01-01T01:00:00Z','2024-01-01T01:00:00Z','2024-01-01'),
      ('second-account',2,2,'2024-01-01T01:00:00Z','2024-01-01T01:00:00Z','2024-01-01');
    INSERT INTO repository_commits VALUES (40,'outside-account-scope'),(40,'second-account');
  `);
  assert.throws(() => new Analytics(db), /Specify an account ID/);
  assert.throws(() => new Analytics(db, 999), /No history run/);
  const first = new Analytics(db, 1);
  assert.equal(first.allTime().coverage.runId, 2);
  assert.equal(first.allTime().activity.authoredCommits, 5);
  assert.equal(first.repository(40), null);
  const second = new Analytics(db, 2);
  assert.deepEqual(second.day('2024-01-01').commits.map(commit => commit.id), ['second-account']);
  assert.equal(second.allTime().coverage.activity.authoredCommits.status, 'unavailable');
});

test('includes co-authored activity once by SHA across periods and repository memberships', t => {
  const { db, checkpoint } = fixture(t);
  db.exec(`
    INSERT INTO commits VALUES ('coauthored',2,1,'2024-03-01T23:00:00Z','2024-03-02T01:00:00Z','2024-03-02');
    INSERT INTO coauthor_repository_commits VALUES (1,10,'coauthored'),(1,20,'coauthored'),(1,10,'shared');
  `);
  checkpoint('coauthor_commits', 2, 10, 'head');
  checkpoint('coauthor_commits', 1, 20, 'head');
  checkpoint('coauthor_commits', 0, 30, 'head');
  const analytics = new Analytics(db);
  const all = analytics.allTime();
  assert.equal(all.coverage.activity.coauthoredCommits.status, 'verified');
  assert.equal(all.activity.authoredCommits, 5);
  assert.equal(all.activity.coauthoredCommits, 1);
  assert.equal(all.activity.contributedCommits, 6);
  assert.equal(all.activity.totalRecords, 10);
  assert.equal(all.committedCommits, 6);
  assert.equal(analytics.year(2024).activity.contributedCommits, 3);
  assert.equal(analytics.month(2024, 3).activity.coauthoredCommits, 1);
  const day = analytics.day('2024-03-02');
  assert.equal(day.commits[0].isCoAuthor, true);
  assert.equal(day.commits[0].isPrimaryAuthor, false);
  assert.deepEqual(day.commits[0].repositoryIds, [10, 20]);
  assert.equal(day.commitsAsCommitter[0].id, 'coauthored');
  assert.equal(analytics.repository(10)?.counts.coauthoredCommits, 1);
  assert.equal(analytics.repository(20)?.counts.coauthoredCommits, 1);
  assert.equal(analytics.compareYears(2024, 2025).changes?.activity.coauthoredCommits, -1);
});

test('keeps pre-backfill stores queryable with unavailable co-author coverage', t => {
  const { db } = fixture(t);
  db.exec('DROP TABLE coauthor_repository_commits; PRAGMA user_version=1');
  const all = new Analytics(db).allTime();
  assert.equal(all.activity.contributedCommits, 5);
  assert.equal(all.coverage.activity.coauthoredCommits.status, 'unavailable');
});
