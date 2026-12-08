CREATE TABLE coauthor_repository_commits (
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  repository_id INTEGER NOT NULL REFERENCES repositories(id),
  sha TEXT NOT NULL REFERENCES commits(sha),
  PRIMARY KEY (account_id,repository_id,sha)
) STRICT;
