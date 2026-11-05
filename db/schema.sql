-- Item 17, the schema in docs/data_model.md. Times are whole milliseconds since 1970, UTC.
-- No foreign key cascades, so a missed child row raises an error and does not vanish silently.
-- Safe to apply twice to the same version. There are no migrations yet, since no real database
-- exists: scripts/apply_schema.ts recreates a local file from scratch. The version below must go
-- up with any change, and the script refuses a remote database built from another version.

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  class_code TEXT NOT NULL,
  scenario_copy TEXT NOT NULL,
  attempt_seeds TEXT NOT NULL,
  versions TEXT NOT NULL,
  admin_token_hash TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  attempt INTEGER NOT NULL DEFAULT 1,
  revealed_attempt INTEGER,
  guided_rounds INTEGER NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('guided', 'decision', 'revealed', 'ended')),
  last_activity_at INTEGER NOT NULL,
  -- The first join. Play time runs from here, so a session made before class is not cut short. Null until then.
  play_started_at INTEGER,
  -- Set by the admin to stop all new joins. Players already in keep playing.
  joins_locked INTEGER NOT NULL DEFAULT 0,
  -- The admin's name in their groups' chats. Empty shows as Instructor.
  instructor_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_class_code ON sessions (class_code);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_admin_token_hash ON sessions (admin_token_hash);
CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions (id),
  group_code TEXT NOT NULL,
  number INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  summary TEXT,
  last_seq INTEGER NOT NULL DEFAULT 0,
  last_hash INTEGER,
  -- The seat whose action carried the out of sync flag, or 0. Clears when that seat sends a clean action.
  flagged INTEGER NOT NULL DEFAULT 0 CHECK (flagged BETWEEN 0 AND 3),
  locked INTEGER NOT NULL DEFAULT 0,
  last_activity_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS groups_group_code ON groups (group_code);
CREATE INDEX IF NOT EXISTS groups_session_id ON groups (session_id);

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups (id),
  nickname TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  seat INTEGER NOT NULL CHECK (seat BETWEEN 1 AND 3),
  stations TEXT NOT NULL,
  left_at INTEGER,
  last_chat_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS members_token_hash ON members (token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS members_active_seat ON members (group_id, seat) WHERE left_at IS NULL;
CREATE INDEX IF NOT EXISTS members_group_id ON members (group_id);

CREATE TABLE IF NOT EXISTS actions (
  group_id TEXT NOT NULL REFERENCES groups (id),
  seq INTEGER NOT NULL,
  action_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  hash INTEGER,
  summary TEXT,
  flagged INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, seq)
) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS actions_group_action_id ON actions (group_id, action_id);

CREATE TABLE IF NOT EXISTS decisions (
  group_id TEXT NOT NULL REFERENCES groups (id),
  attempt INTEGER NOT NULL,
  session_id TEXT NOT NULL REFERENCES sessions (id),
  method TEXT NOT NULL,
  value INTEGER NOT NULL,
  prediction TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, attempt)
);
CREATE INDEX IF NOT EXISTS decisions_session_attempt ON decisions (session_id, attempt);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id TEXT NOT NULL REFERENCES groups (id),
  member_id TEXT REFERENCES members (id),
  text TEXT NOT NULL CHECK (length(text) <= 500),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_group_id ON chat_messages (group_id, id);
CREATE INDEX IF NOT EXISTS chat_messages_member_id ON chat_messages (member_id);

-- No foreign key, as the target varies by kind. expires_at is for scenario codes only.
-- Class and group codes follow their session on read.
CREATE TABLE IF NOT EXISTS codes (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('scenario', 'class', 'group')),
  target_id TEXT NOT NULL,
  expires_at INTEGER
);
CREATE INDEX IF NOT EXISTS codes_target_id ON codes (target_id);

CREATE TABLE IF NOT EXISTS scenarios (
  code TEXT PRIMARY KEY,
  settings TEXT NOT NULL,
  versions TEXT NOT NULL,
  keep INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER
);
CREATE INDEX IF NOT EXISTS scenarios_expires_at ON scenarios (expires_at);

CREATE TABLE IF NOT EXISTS saved_results (
  id TEXT PRIMARY KEY,
  labels TEXT NOT NULL,
  decisions TEXT NOT NULL,
  predictions TEXT NOT NULL,
  outcomes TEXT NOT NULL,
  versions TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  rooms_on INTEGER NOT NULL,
  session_count INTEGER NOT NULL,
  count_month TEXT NOT NULL
);
INSERT OR IGNORE INTO settings (id, rooms_on, session_count, count_month) VALUES (1, 1, 0, '');

CREATE TABLE IF NOT EXISTS clearing_runs (
  id TEXT PRIMARY KEY,
  ran_at INTEGER NOT NULL,
  counts TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS clearing_runs_ran_at ON clearing_runs (ran_at);

CREATE TABLE IF NOT EXISTS failed_lookups (
  address_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('lookup', 'join')),
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (address_hash, kind, window_start)
);
CREATE INDEX IF NOT EXISTS failed_lookups_expires_at ON failed_lookups (expires_at);

PRAGMA user_version = 3;
