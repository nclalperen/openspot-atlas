-- WITHOUT ROWID and no secondary indexes keep each insert to 1 written row (SPEC.md section 5.2).

CREATE TABLE venues (
  id        TEXT PRIMARY KEY,
  lat       REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng       REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m  INTEGER NOT NULL DEFAULT 65 CHECK (radius_m BETWEEN 30 AND 120),
  active    INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
) WITHOUT ROWID;

CREATE TABLE venue_aliases (
  old_id TEXT PRIMARY KEY,
  new_id TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE measurements (
  venue_id    TEXT NOT NULL,
  day         TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  reporter    TEXT NOT NULL CHECK (length(reporter) = 16),
  source      TEXT NOT NULL CHECK (source IN ('web', 'android_manual', 'android_bg')),
  provider    TEXT NOT NULL CHECK (provider IN ('cf_worker', 'mlab_ndt7')),
  time_bucket TEXT NOT NULL CHECK (time_bucket IN ('weekday_am', 'weekday_pm', 'weekend')),
  down_mbps   REAL NOT NULL CHECK (down_mbps > 0 AND down_mbps <= 5000),
  up_mbps     REAL NOT NULL CHECK (up_mbps > 0 AND up_mbps <= 5000),
  latency_ms  REAL NOT NULL CHECK (latency_ms >= 0.5 AND latency_ms <= 10000),
  down_capped INTEGER NOT NULL DEFAULT 0 CHECK (down_capped IN (0, 1)),
  up_capped   INTEGER NOT NULL DEFAULT 0 CHECK (up_capped IN (0, 1)),
  server_code TEXT,
  asn         INTEGER,
  rejected    INTEGER NOT NULL DEFAULT 0 CHECK (rejected IN (0, 1)),
  PRIMARY KEY (venue_id, day, reporter)
) WITHOUT ROWID;

CREATE TABLE tag_votes (
  venue_id TEXT NOT NULL,
  field    TEXT NOT NULL,
  reporter TEXT NOT NULL CHECK (length(reporter) = 16),
  value    TEXT NOT NULL,
  day      TEXT NOT NULL,
  PRIMARY KEY (venue_id, field, reporter)
) WITHOUT ROWID;

CREATE TABLE owner_requests (
  id           TEXT PRIMARY KEY,
  venue_id     TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK (request_type IN ('update_specs', 'delist_venue', 'report_closed')),
  contact      TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_day  TEXT NOT NULL,
  delete_after TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE venue_overrides (
  venue_id            TEXT PRIMARY KEY,
  status              TEXT NOT NULL CHECK (status IN ('active', 'delisted', 'closed')),
  owner_reported_json TEXT,
  updated_day         TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE daily_counters (
  day  TEXT NOT NULL,
  kind TEXT NOT NULL,
  n    INTEGER NOT NULL,
  PRIMARY KEY (day, kind)
) WITHOUT ROWID;
