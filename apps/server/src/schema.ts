// Postgres schema. Applied idempotently on server boot (CREATE TABLE IF NOT EXISTS).
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  username        VARCHAR(20) NOT NULL,
  password_hash   TEXT NOT NULL,
  avatar_emoji    VARCHAR(16) NOT NULL DEFAULT 'pigeon',
  avatar_color    VARCHAR(16) NOT NULL DEFAULT 'amber',
  notify_messages BOOLEAN NOT NULL DEFAULT TRUE,
  notify_pigeon   BOOLEAN NOT NULL DEFAULT TRUE,
  read_receipts   BOOLEAN NOT NULL DEFAULT TRUE,
  locale          VARCHAR(5) NOT NULL DEFAULT 'it',
  is_admin        BOOLEAN NOT NULL DEFAULT FALSE,
  session_epoch   INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id           BIGSERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   CHAR(64) NOT NULL UNIQUE,
  user_agent   VARCHAR(255) NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens (user_id, expires_at);

CREATE TABLE IF NOT EXISTS chats (
  id                  SERIAL PRIMARY KEY,
  user_a_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status              VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  requested_by        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_at         TIMESTAMPTZ,
  disappearing_seconds INTEGER NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_a_id, user_b_id),
  CHECK (user_a_id < user_b_id)
);
CREATE INDEX IF NOT EXISTS chats_requested_idx ON chats (requested_by, created_at);

CREATE TABLE IF NOT EXISTS messages (
  id           BIGSERIAL PRIMARY KEY,
  chat_id      INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reply_to_id  BIGINT REFERENCES messages(id) ON DELETE SET NULL,
  sticker      VARCHAR(24),
  content      TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edited_at    TIMESTAMPTZ,
  deleted_at   TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ,
  expired_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS messages_chat_id_idx ON messages (chat_id, id);
CREATE INDEX IF NOT EXISTS messages_expiry_idx ON messages (expires_at) WHERE expires_at IS NOT NULL AND expired_at IS NULL;
CREATE INDEX IF NOT EXISTS messages_user_time_idx ON messages (user_id, created_at);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      VARCHAR(16) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_reads (
  chat_id              INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_message_id BIGINT NOT NULL DEFAULT 0,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (chat_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_pins (
  chat_id    INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  pinned_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS message_bookmarks (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, message_id)
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id          BIGSERIAL PRIMARY KEY,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id     INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  message_id  BIGINT REFERENCES messages(id) ON DELETE SET NULL,
  reason      VARCHAR(32) NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  status      VARCHAR(16) NOT NULL DEFAULT 'open',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reporter_id <> reported_id)
);

CREATE TABLE IF NOT EXISTS pigeons (
  id                SERIAL PRIMARY KEY,
  chat_id           INTEGER NOT NULL UNIQUE REFERENCES chats(id) ON DELETE CASCADE,
  status            VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active')),
  requested_by      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              VARCHAR(30),
  personality       VARCHAR(16),
  color             VARCHAR(16) NOT NULL DEFAULT 'grigio',
  eyes              VARCHAR(16),
  food              VARCHAR(16) NOT NULL DEFAULT 'panettone',
  accessories       VARCHAR(255),
  hunger            INTEGER NOT NULL DEFAULT 30,
  hunger_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_spoke_at     TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS push_tokens (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      VARCHAR(255) NOT NULL UNIQUE,
  platform   VARCHAR(16) NOT NULL DEFAULT 'unknown',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON push_tokens (user_id);

-- One row per new-contact request: keeps the daily new-conversation quota
-- accurate even after a pending request is cancelled and deleted.
CREATE TABLE IF NOT EXISTS contact_requests (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS contact_requests_user_idx ON contact_requests (user_id, created_at);

-- Profile pictures moved from emoji to illustrated avatar ids; migrate legacy rows.
ALTER TABLE users ALTER COLUMN avatar_emoji SET DEFAULT 'pigeon';
UPDATE users SET avatar_emoji = CASE avatar_emoji
  WHEN '🕊️' THEN 'pigeon'
  WHEN '🐦' THEN 'wing'
  WHEN '🥚' THEN 'egg'
  WHEN '🪺' THEN 'nest'
  WHEN '🌿' THEN 'leaf'
  WHEN '☁️' THEN 'cloud'
  WHEN '🌙' THEN 'moon'
  WHEN '⭐' THEN 'star'
  ELSE avatar_emoji
END
WHERE avatar_emoji NOT IN ('pigeon', 'wing', 'egg', 'nest', 'leaf', 'cloud', 'moon', 'star');
`;
