CREATE TABLE daily (
  day      TEXT NOT NULL,
  machine  TEXT NOT NULL,
  tool     TEXT NOT NULL,
  model    TEXT NOT NULL,
  source   TEXT NOT NULL CHECK (source IN ('otel', 'codexbar')),
  kind     TEXT NOT NULL,
  value    REAL NOT NULL,
  PRIMARY KEY (day, machine, tool, model, source, kind)
) WITHOUT ROWID;

CREATE TABLE activity (
  bucket       TEXT NOT NULL,
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  project      TEXT NOT NULL,
  session_key  TEXT NOT NULL,
  kind         TEXT NOT NULL,
  value        REAL NOT NULL,
  PRIMARY KEY (bucket, machine, tool, project, session_key, kind)
) WITHOUT ROWID;

CREATE TABLE last_seen (
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  received_at  INTEGER NOT NULL,
  PRIMARY KEY (machine, tool)
) WITHOUT ROWID;

CREATE TABLE codexbar_captures (
  day          TEXT NOT NULL,
  machine      TEXT NOT NULL,
  tool         TEXT NOT NULL,
  captured_at  INTEGER NOT NULL,
  PRIMARY KEY (day, machine, tool)
) WITHOUT ROWID;

CREATE TABLE seen_requests (
  hash         TEXT NOT NULL PRIMARY KEY,
  received_at  INTEGER NOT NULL
) WITHOUT ROWID;
