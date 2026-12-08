-- One IANA time zone per database. Every lagos_date column holds civil dates in this zone (legacy column name).
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
-- Archives created before this migration used Africa/Lagos.
INSERT INTO settings(key, value) SELECT 'time_zone', 'Africa/Lagos' WHERE EXISTS (SELECT 1 FROM sync_runs);
