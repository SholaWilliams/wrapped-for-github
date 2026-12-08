CREATE TABLE contributors (
  id INTEGER PRIMARY KEY, node_id TEXT UNIQUE, login TEXT, kind TEXT
) STRICT;
CREATE TABLE identities (
  contributor_id INTEGER NOT NULL REFERENCES contributors(id),
  provider TEXT NOT NULL, provider_id TEXT NOT NULL,
  PRIMARY KEY (provider, provider_id)
) STRICT;
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY REFERENCES contributors(id), created_utc TEXT NOT NULL
) STRICT;
CREATE TABLE sync_runs (
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id),
  cutoff_utc TEXT NOT NULL, finished_utc TEXT,
  state TEXT NOT NULL CHECK(state IN ('running','complete','partial'))
) STRICT;
CREATE TABLE repositories (
  id INTEGER PRIMARY KEY, node_id TEXT UNIQUE NOT NULL,
  owner_id INTEGER REFERENCES contributors(id), full_name TEXT NOT NULL,
  visibility TEXT NOT NULL, owner_kind TEXT, default_branch TEXT,
  archived INTEGER NOT NULL, fork INTEGER NOT NULL,
  created_utc TEXT NOT NULL, updated_utc TEXT NOT NULL, pushed_utc TEXT
) STRICT;
CREATE TABLE run_repositories (
  run_id INTEGER NOT NULL REFERENCES sync_runs(id),
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  PRIMARY KEY(run_id,repository_id)
) STRICT;
CREATE TABLE commits (
  sha TEXT PRIMARY KEY, author_id INTEGER REFERENCES contributors(id),
  committer_id INTEGER REFERENCES contributors(id), authored_utc TEXT,
  committed_utc TEXT, lagos_date TEXT
) STRICT;
CREATE TABLE repository_commits (
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  sha TEXT NOT NULL REFERENCES commits(sha),
  PRIMARY KEY(repository_id,sha)
) STRICT;
CREATE TABLE commit_walks (
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  head TEXT NOT NULL, account_id INTEGER NOT NULL REFERENCES accounts(id),
  record_count INTEGER NOT NULL, PRIMARY KEY(repository_id,head,account_id)
) STRICT;
CREATE TABLE pull_requests (
  id INTEGER PRIMARY KEY, node_id TEXT UNIQUE NOT NULL,
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  number INTEGER NOT NULL, author_id INTEGER REFERENCES contributors(id),
  state TEXT NOT NULL, title TEXT NOT NULL, created_utc TEXT NOT NULL,
  updated_utc TEXT NOT NULL, closed_utc TEXT, merged_utc TEXT, lagos_date TEXT NOT NULL,
  UNIQUE(repository_id,number)
) STRICT;
CREATE TABLE reviews (
  node_id TEXT PRIMARY KEY, pull_request_id INTEGER NOT NULL REFERENCES pull_requests(id),
  reviewer_id INTEGER REFERENCES contributors(id), state TEXT NOT NULL,
  submitted_utc TEXT NOT NULL, lagos_date TEXT NOT NULL
) STRICT;
CREATE TABLE issues (
  id INTEGER PRIMARY KEY, node_id TEXT UNIQUE NOT NULL,
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  number INTEGER NOT NULL, author_id INTEGER REFERENCES contributors(id),
  state TEXT NOT NULL, title TEXT NOT NULL, created_utc TEXT NOT NULL,
  updated_utc TEXT NOT NULL, closed_utc TEXT, lagos_date TEXT NOT NULL,
  UNIQUE(repository_id,number)
) STRICT;
CREATE TABLE releases (
  id INTEGER PRIMARY KEY, node_id TEXT UNIQUE NOT NULL,
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  author_id INTEGER REFERENCES contributors(id), tag TEXT NOT NULL,
  draft INTEGER NOT NULL, prerelease INTEGER NOT NULL,
  created_utc TEXT NOT NULL, published_utc TEXT, lagos_date TEXT
) STRICT;
CREATE TABLE calendar_years (
  account_id INTEGER NOT NULL REFERENCES accounts(id), year INTEGER NOT NULL,
  observed_utc TEXT NOT NULL, total INTEGER NOT NULL, restricted INTEGER NOT NULL,
  visible_commits INTEGER NOT NULL, visible_prs INTEGER NOT NULL,
  visible_reviews INTEGER NOT NULL, visible_issues INTEGER NOT NULL,
  visible_repositories INTEGER NOT NULL, PRIMARY KEY(account_id,year)
) STRICT;
CREATE TABLE calendar_entries (
  account_id INTEGER NOT NULL, year INTEGER NOT NULL, github_date TEXT NOT NULL,
  count INTEGER NOT NULL CHECK(count>=0), PRIMARY KEY(account_id,github_date),
  FOREIGN KEY(account_id,year) REFERENCES calendar_years(account_id,year)
) STRICT;
CREATE TABLE repository_languages (
  repository_id INTEGER NOT NULL REFERENCES repositories(id), language TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK(bytes>=0), observed_utc TEXT NOT NULL,
  PRIMARY KEY(repository_id,language)
) STRICT;
CREATE TABLE pagination_checkpoints (
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES sync_runs(id),
  repository_id INTEGER REFERENCES repositories(id),
  kind TEXT NOT NULL, scope TEXT NOT NULL, cursor TEXT,
  status TEXT NOT NULL DEFAULT 'NOT_CHECKED'
    CHECK(status IN ('NOT_CHECKED','PARTIAL','VERIFIED','UNAVAILABLE','ZERO_ACTIVITY')),
  done INTEGER NOT NULL DEFAULT 0, records INTEGER NOT NULL DEFAULT 0,
  pages INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX checkpoint_scope ON pagination_checkpoints(run_id,coalesce(repository_id,0),kind,scope);
CREATE INDEX pending_checkpoints ON pagination_checkpoints(run_id,done,kind);
CREATE INDEX pr_repository ON pull_requests(repository_id,id);
CREATE INDEX review_pr ON reviews(pull_request_id);
CREATE TABLE coverage_records (
  checkpoint_id INTEGER PRIMARY KEY REFERENCES pagination_checkpoints(id),
  observed_utc TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL
) STRICT;
CREATE TABLE collection_errors (
  id INTEGER PRIMARY KEY, checkpoint_id INTEGER NOT NULL REFERENCES pagination_checkpoints(id),
  observed_utc TEXT NOT NULL, code TEXT NOT NULL
) STRICT;
