-- Lines changed per commit, classified by file type. No paths, diffs or contents are stored.
-- One status row per commit SHA is the checkpoint of the --composition pass (reports/code-composition-spec.md §4).
CREATE TABLE commit_line_stats (
  sha TEXT PRIMARY KEY REFERENCES commits(sha),
  repository_id INTEGER REFERENCES repositories(id),
  status TEXT NOT NULL CHECK(status IN ('VERIFIED','PARTIAL','UNAVAILABLE')),
  error_code TEXT,
  attempts INTEGER NOT NULL DEFAULT 1 CHECK(attempts>=1),
  additions INTEGER CHECK(additions>=0),
  deletions INTEGER CHECK(deletions>=0),
  files INTEGER CHECK(files>=0),
  parents INTEGER CHECK(parents>=0),
  rules_version INTEGER NOT NULL,
  observed_utc TEXT NOT NULL,
  CHECK(status<>'VERIFIED' OR (additions IS NOT NULL AND deletions IS NOT NULL AND files IS NOT NULL AND parents IS NOT NULL))
) STRICT;
CREATE TABLE commit_file_lines (
  sha TEXT NOT NULL REFERENCES commit_line_stats(sha) ON DELETE CASCADE,
  file_index INTEGER NOT NULL CHECK(file_index>=0),
  file_key TEXT NOT NULL,
  exclusion TEXT CHECK(exclusion IN ('lockfile','vendored','build_output','generated','data')),
  file_status TEXT NOT NULL,
  additions INTEGER NOT NULL CHECK(additions>=0),
  deletions INTEGER NOT NULL CHECK(deletions>=0),
  PRIMARY KEY(sha,file_index)
) STRICT;
CREATE INDEX commit_file_key ON commit_file_lines(file_key);
