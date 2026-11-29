-- Phoenix Racing — Multi-Provider OAuth Accounts Schema (Google, Discord, GitHub, Twitch)

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT,
  display_name TEXT NOT NULL,
  username TEXT,
  avatar_url TEXT,
  sandbox_mode INTEGER NOT NULL DEFAULT 0,
  linked_at TEXT NOT NULL,
  PRIMARY KEY (provider, provider_user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user ON oauth_accounts(user_id);
