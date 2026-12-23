// Postgres schema. Applied idempotently on server boot (CREATE TABLE IF NOT EXISTS).
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  username        VARCHAR(20) NOT NULL,
  email           VARCHAR(254),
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

-- One-time recovery codes: only an HMAC of each normalized code is stored.
CREATE TABLE IF NOT EXISTS recovery_codes (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS recovery_codes_user_idx ON recovery_codes (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS recovery_codes_user_hash_idx ON recovery_codes (user_id, code_hash);

ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(254);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email)) WHERE email IS NOT NULL;

-- Legal acceptance (Terms + Privacy) and opt-in presence.
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_version VARCHAR(16);
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS show_last_seen BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

-- Short-lived email recovery codes (6 digits, HMAC-SHA256 stored).
CREATE TABLE IF NOT EXISTS email_codes (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    VARCHAR(16) NOT NULL DEFAULT 'recover' CHECK (purpose IN ('recover')),
  code_hash  CHAR(64) NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS email_codes_user_idx ON email_codes (user_id, purpose, created_at DESC);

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
  expired_at   TIMESTAMPTZ,
  forwarded    BOOLEAN NOT NULL DEFAULT FALSE,
  link_preview JSONB
);
CREATE INDEX IF NOT EXISTS messages_chat_id_idx ON messages (chat_id, id);
CREATE INDEX IF NOT EXISTS messages_expiry_idx ON messages (expires_at) WHERE expires_at IS NOT NULL AND expired_at IS NULL;
CREATE INDEX IF NOT EXISTS messages_user_time_idx ON messages (user_id, created_at);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS forwarded BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS link_preview JSONB;

-- Uploaded media (voice notes): files live on disk keyed by storage_key.
CREATE TABLE IF NOT EXISTS media (
  id          BIGSERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        VARCHAR(16) NOT NULL CHECK (kind IN ('voice')),
  mime        VARCHAR(64) NOT NULL,
  size_bytes  INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  storage_key VARCHAR(64) NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS media_user_idx ON media (user_id, created_at);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_id BIGINT REFERENCES media(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS messages_media_idx ON messages (media_id) WHERE media_id IS NOT NULL;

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
  session_id BIGINT REFERENCES refresh_tokens(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON push_tokens (user_id);
ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS session_id BIGINT REFERENCES refresh_tokens(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS push_tokens_session_idx ON push_tokens (session_id);

-- One row per new-contact request: keeps the daily new-conversation quota
-- accurate even after a pending request is cancelled and deleted.
CREATE TABLE IF NOT EXISTS contact_requests (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS contact_requests_user_idx ON contact_requests (user_id, created_at);

-- Shared dovecote: a global pool of pigeons anyone can adopt from.
CREATE TABLE IF NOT EXISTS dovecote (
  id               SERIAL PRIMARY KEY,
  name             VARCHAR(30) NOT NULL,
  personality      VARCHAR(16) NOT NULL,
  color            VARCHAR(16) NOT NULL DEFAULT 'grigio',
  eyes             VARCHAR(16),
  food             VARCHAR(16) NOT NULL DEFAULT 'panettone',
  accessories      VARCHAR(255),
  stage            VARCHAR(16) NOT NULL DEFAULT 'adult',
  origin           VARCHAR(16) NOT NULL DEFAULT 'wild',
  reserved_chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  reserved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS dovecote_reserved_chat_idx
  ON dovecote (reserved_chat_id) WHERE reserved_chat_id IS NOT NULL;
ALTER TABLE dovecote ADD COLUMN IF NOT EXISTS stage VARCHAR(16) NOT NULL DEFAULT 'adult';

-- One pending adoption (or swap) per chat, waiting for the partner's answer.
CREATE TABLE IF NOT EXISTS pigeon_requests (
  chat_id      INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  dovecote_id  INTEGER NOT NULL REFERENCES dovecote(id) ON DELETE CASCADE,
  requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Permanent registry of every pigeon ever created (including ones never adopted),
-- with its current lifecycle status. Kept independent from the live tables so
-- history survives adoption, swaps and chat deletion.
CREATE TABLE IF NOT EXISTS pigeon_registry (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(30) NOT NULL,
  personality VARCHAR(16) NOT NULL,
  color       VARCHAR(16) NOT NULL DEFAULT 'grigio',
  eyes        VARCHAR(16),
  food        VARCHAR(16) NOT NULL DEFAULT 'panettone',
  accessories VARCHAR(255),
  stage       VARCHAR(16) NOT NULL DEFAULT 'adult',
  origin      VARCHAR(16) NOT NULL DEFAULT 'wild',
  status      VARCHAR(16) NOT NULL DEFAULT 'dovecote' CHECK (status IN ('dovecote', 'reserved', 'adopted')),
  chat_id     INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  adoptions   INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  adopted_at  TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS pigeon_registry_status_idx ON pigeon_registry (status);
ALTER TABLE dovecote ADD COLUMN IF NOT EXISTS registry_id INTEGER REFERENCES pigeon_registry(id) ON DELETE SET NULL;
ALTER TABLE pigeons ADD COLUMN IF NOT EXISTS registry_id INTEGER REFERENCES pigeon_registry(id) ON DELETE SET NULL;

-- Pigeons have a fixed life stage (chick/young/adult/elder) and do not age over time.
ALTER TABLE pigeons ADD COLUMN IF NOT EXISTS stage VARCHAR(16) NOT NULL DEFAULT 'adult';

-- Backfill registry entries for pigeons/candidates created before tracking existed.
DO $$
DECLARE
  r RECORD;
  rid INTEGER;
BEGIN
  FOR r IN SELECT * FROM pigeons WHERE registry_id IS NULL AND status = 'active' LOOP
    INSERT INTO pigeon_registry
      (name, personality, color, eyes, food, accessories, stage, origin, status, chat_id, adoptions, created_at, adopted_at)
    VALUES
      (COALESCE(NULLIF(r.name, ''), 'Piccione'), COALESCE(NULLIF(r.personality, ''), 'chaotic'),
       r.color, r.eyes, r.food, r.accessories, r.stage, 'wild', 'adopted', r.chat_id, 1, r.created_at, r.created_at)
    RETURNING id INTO rid;
    UPDATE pigeons SET registry_id = rid WHERE id = r.id;
  END LOOP;
  FOR r IN SELECT * FROM dovecote WHERE registry_id IS NULL LOOP
    INSERT INTO pigeon_registry
      (name, personality, color, eyes, food, accessories, stage, origin, status, chat_id, adoptions, created_at)
    VALUES
      (r.name, r.personality, r.color, r.eyes, r.food, r.accessories, r.stage, r.origin,
       CASE WHEN r.reserved_chat_id IS NOT NULL THEN 'reserved' ELSE 'dovecote' END,
       r.reserved_chat_id, 0, r.created_at)
    RETURNING id INTO rid;
    UPDATE dovecote SET registry_id = rid WHERE id = r.id;
  END LOOP;
END $$;

-- If a pigeon leaves the live table (chat/account deletion), free its registry entry.
CREATE OR REPLACE FUNCTION pigeon_registry_release_on_delete() RETURNS TRIGGER AS $$
BEGIN
  IF OLD.registry_id IS NOT NULL THEN
    UPDATE pigeon_registry
       SET status = 'dovecote', chat_id = NULL, origin = 'returned', updated_at = NOW()
     WHERE id = OLD.registry_id AND status = 'adopted';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS pigeon_registry_release ON pigeons;
CREATE TRIGGER pigeon_registry_release
  AFTER DELETE ON pigeons
  FOR EACH ROW EXECUTE FUNCTION pigeon_registry_release_on_delete();

-- Legacy column kept for older exports; not used to compute age anymore.
ALTER TABLE pigeons ADD COLUMN IF NOT EXISTS hatched_at TIMESTAMPTZ;
UPDATE pigeons
   SET hatched_at = GREATEST(created_at, NOW() - INTERVAL '20 days')
 WHERE hatched_at IS NULL;
ALTER TABLE pigeons ALTER COLUMN hatched_at SET DEFAULT NOW();
ALTER TABLE pigeons ALTER COLUMN hatched_at SET NOT NULL;

-- Adoption requests used to live in pigeons.status = 'pending'; they are now
-- in pigeon_requests, so any leftover pending row is just stale state.
DELETE FROM pigeons WHERE status = 'pending';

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
