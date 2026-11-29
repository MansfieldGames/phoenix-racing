-- Phoenix Racing — Cloudflare D1 Cloud Saves, Accounts & Leaderboard Schema

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  display_name TEXT NOT NULL,
  driver_code TEXT NOT NULL,
  password_hash TEXT,
  password_salt TEXT,
  auth_provider TEXT NOT NULL DEFAULT 'local',
  epic_account_id TEXT UNIQUE,
  epic_display_name TEXT,
  epic_deployment_id TEXT,
  epic_linked_at TEXT,
  epic_sandbox_mode INTEGER NOT NULL DEFAULT 0,
  loadout_json TEXT,
  preferred_track_id TEXT,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cloud_saves (
  user_id TEXT PRIMARY KEY,
  loadout_json TEXT NOT NULL,
  preferred_track_id TEXT NOT NULL,
  weather_setting TEXT NOT NULL DEFAULT 'sunny',
  session_format TEXT NOT NULL DEFAULT 'qualifying_race',
  race_duration TEXT NOT NULL DEFAULT 'sprint',
  auto_fuel INTEGER NOT NULL DEFAULT 1,
  manual_fuel_level REAL,
  career_races INTEGER NOT NULL DEFAULT 0,
  career_wins INTEGER NOT NULL DEFAULT 0,
  career_podiums INTEGER NOT NULL DEFAULT 0,
  total_laps_completed INTEGER NOT NULL DEFAULT 0,
  best_laps_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS leaderboard_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  player_name TEXT NOT NULL,
  code TEXT NOT NULL,
  track_id TEXT NOT NULL,
  best_lap_ms INTEGER NOT NULL,
  total_time_ms INTEGER NOT NULL,
  chassis TEXT NOT NULL,
  engine TEXT NOT NULL,
  tires TEXT NOT NULL,
  auth_provider TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_epic_id ON users(epic_account_id);
CREATE INDEX IF NOT EXISTS idx_leaderboard_track_lap ON leaderboard_entries(track_id, best_lap_ms ASC);
