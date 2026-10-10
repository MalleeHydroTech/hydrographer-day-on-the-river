CREATE TABLE IF NOT EXISTS score_runs (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  started_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scores (
  run_id TEXT PRIMARY KEY REFERENCES score_runs(id),
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 1000),
  display_alias TEXT NOT NULL,
  requested_alias TEXT,
  moderation TEXT NOT NULL CHECK (moderation IN ('approved', 'pending', 'rejected')),
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1))
);
CREATE INDEX IF NOT EXISTS scores_public_order ON scores(removed, score DESC, created_at, run_id);
CREATE INDEX IF NOT EXISTS scores_moderation ON scores(moderation, created_at);

CREATE TABLE IF NOT EXISTS score_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS score_rate_limits_expiry ON score_rate_limits(expires_at);

CREATE TABLE IF NOT EXISTS score_moderation_events (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES score_runs(id),
  action TEXT NOT NULL CHECK (action IN ('approve', 'reject', 'remove')),
  created_at TEXT NOT NULL
);
