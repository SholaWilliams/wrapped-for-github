export type ActivityKind = 'authoredCommits' | 'coauthoredCommits' | 'pullRequests' | 'reviews' | 'issues' | 'releases';
export type ActivityCounts = Record<ActivityKind, number> & { contributedCommits: number; totalRecords: number };
export type CoverageStatus = 'verified' | 'partial' | 'unavailable';

export interface DateRange {
  start: string;
  end: string;
}

export interface ObservationWindow {
  throughDate: string | null;
  state: 'complete' | 'partial' | 'unobserved';
}

export interface AnalyticsPeriod extends DateRange {
  calendar: ObservationWindow;
  records: ObservationWindow;
}

export interface SourceCoverage {
  status: CoverageStatus;
  verifiedRepositories: number;
  scopedRepositories: number;
}

export interface HistoryCoverage {
  runId: number;
  runState: 'complete' | 'partial' | 'running';
  cutoffUtc: string;
  discoveryVerified: boolean;
  calendarYearsDiscovered: boolean;
  repositoriesInLatestRun: number;
  activity: Record<ActivityKind, SourceCoverage>;
  committedCommits: 'stored_authorship_records_only';
}

export interface RankedDay {
  date: string;
  count: number;
}

export interface CalendarAnalytics {
  status: CoverageStatus;
  expectedDays: number;
  verifiedDays: number;
  partialDays: number;
  observedThroughDate: string | null;
  observations: { year: number; cutoffUtc: string }[];
  contributions: number | null;
  activeDays: number | null;
  activeMonths: number | null;
  mostActiveMonth: { month: string; count: number } | null;
  mostActiveWeekday: { weekday: number; count: number } | null;
  mostActiveDay: RankedDay | null;
  weekdayContributions: readonly number[] | null;
  longestStreak: (DateRange & { days: number }) | null;
  averagePerActiveDay: number | null;
  activityRange: DateRange | null;
}

export interface LanguageComposition {
  basis: 'latest_verified_repository_snapshots';
  historicalSnapshots: 'unavailable';
  status: CoverageStatus;
  repositories: number;
  repositoriesWithSnapshot: number;
  observedUtcRange: DateRange | null;
  totalBytes: number | null;
  languages: { language: string; bytes: number; share: number | null }[];
}

export interface ActivityRecordBase {
  id: string;
  repositoryIds: readonly number[];
  attributionConfidence: 'github_linked_account_id';
}

export interface CommitRecord extends ActivityRecordBase {
  kind: 'commit';
  isPrimaryAuthor: boolean;
  isCoAuthor: boolean;
  isCommitter: boolean;
  authoredUtc: string | null;
  committedUtc: string | null;
  authoredDate: string | null;
  committedDate: string | null;
}

export interface ObjectActivityRecord extends ActivityRecordBase {
  kind: 'pullRequests' | 'reviews' | 'issues' | 'releases';
  occurredUtc: string;
  date: string;
}

export interface InstantRange {
  firstUtc: string;
  latestUtc: string;
}

export interface RepositoryActivity {
  repositoryId: number;
  counts: ActivityCounts;
  recordShare: number;
  commitShare: number | null;
}

export interface PeriodAnalytics {
  period: AnalyticsPeriod;
  coverage: HistoryCoverage;
  calendar: CalendarAnalytics;
  activity: ActivityCounts;
  committedCommits: number;
  repositoryCount: number;
  repositories: RepositoryActivity[];
  languages: LanguageComposition;
  activityRange: InstantRange | null;
}

export interface AllTimeAnalytics extends PeriodAnalytics {
  undatedAuthoredCommits: number;
  undatedCoauthoredCommits: number;
  undatedCommittedCommits: number;
  commitsByYear: { year: number; authoredCommits: number; coauthoredCommits: number; contributedCommits: number;
    committedCommits: number; period: AnalyticsPeriod }[];
}

export interface DailyAnalytics extends PeriodAnalytics {
  contributionCalendarCount: number | null;
  involvedRepositoryIds: number[];
  commits: readonly CommitRecord[];
  commitsAsCommitter: readonly CommitRecord[];
  pullRequests: readonly ObjectActivityRecord[];
  reviews: readonly ObjectActivityRecord[];
  issues: readonly ObjectActivityRecord[];
  releases: readonly ObjectActivityRecord[];
}

export interface RepositoryMetadata {
  id: number;
  fullName: string;
  ownerId: number | null;
  ownerKind: string | null;
  ownedByAccount: boolean;
  visibility: string;
  lastSeenRunId: number;
  inLatestRun: boolean;
}

export interface RepositoryAnalytics extends RepositoryMetadata {
  counts: ActivityCounts;
  coverage: HistoryCoverage;
  languages: LanguageComposition;
  activityRange: InstantRange | null;
  observedSpanDays: number | null;
  activityByYear: { year: number; counts: ActivityCounts; period: AnalyticsPeriod }[];
}

export interface YearComparison {
  earlierYear: number;
  laterYear: number;
  basis: 'full_years' | 'matched_through_month_day' | 'unavailable';
  earlier: PeriodAnalytics | null;
  later: PeriodAnalytics | null;
  changes: {
    activity: ActivityCounts;
    calendar: {
      contributions: number;
      activeDays: number;
      activeMonths: number;
      averagePerActiveDay: number | null;
      weekdayContributions: number[];
      longestStreakDays: number;
    } | null;
    repositories: {
      repositoryId: number;
      earlierRecords: number;
      laterRecords: number;
      recordShareChange: number;
      trend: 'emerging' | 'declining' | 'increasing' | 'unchanged';
    }[];
    languageComposition: {
      language: string;
      earlierShare: number;
      laterShare: number;
      shareChange: number;
    }[] | null;
  } | null;
}

// ---- Code composition (reports/code-composition-spec.md §5, rules version 2). Additive: existing types unchanged. ----

/** Why lines are left out of language and repository lines. The first five are stored by the line pass;
 *  `bulk_import` and `large_added_file` are applied when analytics read the data (rules version 2). */
export type CompositionExclusion =
  'lockfile' | 'vendored' | 'build_output' | 'generated' | 'data' | 'bulk_import' | 'large_added_file';

export interface LanguageLines {
  language: string;
  type: 'programming' | 'markup' | 'data' | 'prose' | 'other';
  added: number;
  deleted: number;
  changed: number;
  /** changed ÷ counted lines changed of the period; null when nothing was counted. */
  share: number | null;
}

export interface FrameworkExposure {
  id: string;
  name: string;
  category: 'web' | 'ui' | 'mobile' | 'desktop' | 'data' | 'test' | 'platform' | 'tooling';
  /** Repositories where the framework was present in the year of at least one in-scope commit. */
  repositoryIds: number[];
  /** Your authored non-merge commits in those repositories, in years where the framework was present. */
  commits: number;
  /** Counted lines changed by those commits. */
  changed: number;
  firstYear: number;
  lastYear: number;
  /** Distinct version specs as written in manifests, sorted. */
  versions: string[];
}

export interface RuntimeUse {
  /** Display label from runtimeLabel(): ".NET Framework 4.8", ".NET 8", "Node.js 18". */
  runtime: string;
  platform: string;
  repositoryIds: number[];
  firstYear: number;
  lastYear: number;
}

export interface StackUpgrade {
  repositoryId: number;
  /** The later snapshot year, where the new value first appears. */
  year: number;
  kind: 'runtime' | 'framework';
  /** Runtime label, or "{framework name} {major}". A move from Xamarin to .NET MAUI is kind 'framework'. */
  from: string;
  to: string;
}

export interface CodeComposition {
  rulesVersion: 2;
  /** verified: every in-scope commit has VERIFIED line data. partial: some lack it. unavailable: none have it. */
  status: CoverageStatus;
  commits: {
    /** Your authored (primary-author) non-merge commits with authoredDate in the range. */
    inScope: number;
    measured: number;
    /** STATS_MISMATCH rows: exact totals, short per-file split. */
    partial: number;
    unavailable: number;
    /** No line-stats row yet (pass not run for them). */
    missing: number;
    /** Merge commits by you in the range, left out. */
    merges: number;
    bulkImports: number;
  };
  /** Counted lines only. */
  lines: { added: number; deleted: number; changed: number };
  excluded: Record<CompositionExclusion, number>;
  /** Commit totals minus listed file lines (oversized files GitHub did not count), outside bulk imports. */
  unattributed: number;
  /** Co-author credits, never added to `lines`. */
  coauthored: { commits: number; changed: number };
  /** Sorted by changed, descending. */
  languages: LanguageLines[];
  /** Sorted by changed, descending. topLanguage: the programming language with most counted lines, else null. */
  repositories: { repositoryId: number; commits: number; changed: number; topLanguage: string | null }[];
  /** Sorted by commits, then changed, descending. */
  frameworks: FrameworkExposure[];
  runtimes: RuntimeUse[];
  /** Upgrades whose year falls in the range. */
  upgrades: StackUpgrade[];
  /** Snapshots (repository-years) behind `frameworks`: verified if all scoped repository-years have VERIFIED snapshots. */
  frameworkCoverage: { status: CoverageStatus; snapshots: number; scoped: number };
}

export interface RepositoryComposition {
  repositoryId: number;
  total: CodeComposition;
  byYear: { year: number; composition: CodeComposition }[];
  snapshots: { year: number; status: CoverageStatus; frameworks: { id: string; name: string; versions: string[] }[]; runtimes: string[] }[];
}

/** Line data for one commit of a day, for the day drawer. */
export interface CommitLines {
  sha: string;
  status: 'verified' | 'partial' | 'unavailable' | 'missing';
  /** GitHub commit totals; null unless measured. */
  added: number | null;
  deleted: number | null;
  /** Counted lines (after exclusions); null unless measured. */
  counted: number | null;
  /** Programming language with most counted lines in the commit, else the language with most counted lines, else null. */
  language: string | null;
  merge: boolean;
  bulkImport: boolean;
}
