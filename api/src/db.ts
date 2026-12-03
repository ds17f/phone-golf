import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type DB = DatabaseSync;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS players (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  platform    TEXT NOT NULL,            -- ios | android | web
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  invite_code  TEXT NOT NULL UNIQUE,
  owner_id     TEXT NOT NULL REFERENCES players(id),
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  joined_at  TEXT NOT NULL,
  PRIMARY KEY (group_id, player_id)
);

-- Handicap history. The value that applies to a day is the latest row
-- with effective_date <= that day. Changes take effect the next day.
CREATE TABLE IF NOT EXISTS handicaps (
  group_id        TEXT NOT NULL,
  player_id       TEXT NOT NULL,
  effective_date  TEXT NOT NULL,        -- YYYY-MM-DD
  value           INTEGER NOT NULL,
  source          TEXT NOT NULL,        -- start | manual | suggestion
  created_at      TEXT NOT NULL,
  PRIMARY KEY (group_id, player_id, effective_date),
  FOREIGN KEY (group_id, player_id) REFERENCES memberships(group_id, player_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS courses (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  start_date  TEXT NOT NULL,            -- hole 1 date, YYYY-MM-DD
  layout      TEXT,                     -- catalog id (courses/catalog.json), or NULL
  created_by  TEXT NOT NULL REFERENCES players(id),
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holes (
  course_id  TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  hole       INTEGER NOT NULL,          -- 1..18
  date       TEXT NOT NULL,
  par        INTEGER NOT NULL,
  -- easy, normal or hard. A change starts on the next day, thus each hole has its own.
  difficulty TEXT NOT NULL DEFAULT 'normal',
  PRIMARY KEY (course_id, hole)
);

-- One number per player per local day, shared by every group the player is in.
CREATE TABLE IF NOT EXISTS scores (
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  count       INTEGER NOT NULL,
  metric      TEXT NOT NULL,            -- unlocks | pickups
  source      TEXT NOT NULL,            -- auto | manual
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (player_id, date)
);

-- More keys for one player: a browser that signed in with a login code.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,            -- web
  created_at  TEXT NOT NULL
);

-- Short codes that the app shows. A browser types one to sign in. One use.
CREATE TABLE IF NOT EXISTS login_codes (
  code_hash   TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL
);
`;

/** Columns that came after the first release. CREATE TABLE IF NOT EXISTS does not add them. */
function migrate(db: DatabaseSync) {
  const cols = (db.prepare("PRAGMA table_info(courses)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("layout")) db.exec("ALTER TABLE courses ADD COLUMN layout TEXT");
  const holeCols = (db.prepare("PRAGMA table_info(holes)").all() as { name: string }[]).map((c) => c.name);
  if (!holeCols.includes("difficulty")) {
    db.exec("ALTER TABLE holes ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'normal'");
  }

  // Version 1: a handicap is the normal day, not the normal day minus the
  // average par. Add the average par of the courses of the group to each
  // old handicap, so that the targets stay about the same.
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (version < 1) {
    db.exec(`
      BEGIN;
      UPDATE handicaps SET value = value + COALESCE((
        SELECT CAST(ROUND(AVG(h.par)) AS INTEGER) FROM holes h JOIN courses c ON c.id = h.course_id
        WHERE c.group_id = handicaps.group_id), 0);
      PRAGMA user_version = 1;
      COMMIT;`);
  }
}

export function openDb(path: string): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  migrate(db);
  return db;
}
