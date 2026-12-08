-- Frameworks and runtimes per repository per Lagos year, read from dependency manifests at one commit
-- (reports/code-composition-spec.md §4.2). Only catalogue matches and counts are stored: no paths or manifest contents.
-- One status row per (repository, year) is the checkpoint of the snapshot pass.
CREATE TABLE repository_snapshots (
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  year INTEGER NOT NULL,
  sha TEXT NOT NULL REFERENCES commits(sha),
  status TEXT NOT NULL CHECK(status IN ('VERIFIED','PARTIAL','UNAVAILABLE')),
  error_code TEXT,
  attempts INTEGER NOT NULL DEFAULT 1 CHECK(attempts>=1),
  manifests INTEGER CHECK(manifests>=0),
  dependencies INTEGER CHECK(dependencies>=0),
  unmatched_dependencies INTEGER CHECK(unmatched_dependencies>=0),
  catalogue_version INTEGER NOT NULL,
  observed_utc TEXT NOT NULL,
  PRIMARY KEY(repository_id,year)
) STRICT;
CREATE TABLE snapshot_frameworks (
  repository_id INTEGER NOT NULL,
  year INTEGER NOT NULL,
  framework_id TEXT NOT NULL,
  manifest_kind TEXT NOT NULL,
  version_spec TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(repository_id,year,framework_id,manifest_kind,version_spec),
  FOREIGN KEY(repository_id,year) REFERENCES repository_snapshots(repository_id,year) ON DELETE CASCADE
) STRICT;
CREATE TABLE snapshot_runtimes (
  repository_id INTEGER NOT NULL,
  year INTEGER NOT NULL,
  runtime TEXT NOT NULL,
  manifest_kind TEXT NOT NULL,
  PRIMARY KEY(repository_id,year,runtime,manifest_kind),
  FOREIGN KEY(repository_id,year) REFERENCES repository_snapshots(repository_id,year) ON DELETE CASCADE
) STRICT;
