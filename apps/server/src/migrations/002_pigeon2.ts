// Pigeon 2: groups, rich media, receipts, web push, pigeon progress, secret chats.
// Additive only: no user content is removed or rewritten.
export const MIGRATION_002 = `
CREATE TABLE app_settings (
  key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN display_name VARCHAR(40);
ALTER TABLE users ADD COLUMN bio VARCHAR(160) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN avatar_media_id BIGINT;
ALTER TABLE users ADD COLUMN theme VARCHAR(8) NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark'));

-- The token replaced by the last refresh: accepted for a moment, in case the answer got lost.
ALTER TABLE refresh_tokens ADD COLUMN previous_hash CHAR(64);
ALTER TABLE refresh_tokens ADD COLUMN rotated_at TIMESTAMPTZ;
CREATE INDEX refresh_tokens_previous_idx ON refresh_tokens (previous_hash) WHERE previous_hash IS NOT NULL;

ALTER TABLE chats ADD COLUMN kind VARCHAR(8) NOT NULL DEFAULT 'direct' CHECK (kind IN ('direct','group','secret'));
ALTER TABLE chats ADD COLUMN title VARCHAR(60);
ALTER TABLE chats ADD COLUMN description VARCHAR(300) NOT NULL DEFAULT '';
ALTER TABLE chats ADD COLUMN avatar_media_id BIGINT;
ALTER TABLE chats ADD COLUMN invite_code VARCHAR(32) UNIQUE;
ALTER TABLE chats ALTER COLUMN user_a_id DROP NOT NULL;
ALTER TABLE chats ALTER COLUMN user_b_id DROP NOT NULL;
ALTER TABLE chats ALTER COLUMN requested_by DROP NOT NULL;
ALTER TABLE chats DROP CONSTRAINT chats_user_a_id_user_b_id_key;
CREATE UNIQUE INDEX chats_direct_pair_idx ON chats (user_a_id, user_b_id) WHERE kind = 'direct';
ALTER TABLE chats ADD CONSTRAINT chats_pair_check CHECK (kind = 'group' OR (user_a_id IS NOT NULL AND user_b_id IS NOT NULL));
-- A group must outlive the account that created it.
ALTER TABLE chats DROP CONSTRAINT chats_requested_by_fkey;
ALTER TABLE chats ADD CONSTRAINT chats_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE chat_members (
  chat_id     INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        VARCHAR(8) NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at     TIMESTAMPTZ,
  visible_from_id BIGINT NOT NULL DEFAULT 0,
  muted_until TIMESTAMPTZ,
  archived    BOOLEAN NOT NULL DEFAULT FALSE,
  pinned_at   TIMESTAMPTZ,
  delivered_message_id BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX chat_members_user_idx ON chat_members (user_id) WHERE left_at IS NULL;
INSERT INTO chat_members (chat_id, user_id, joined_at)
  SELECT id, user_a_id, created_at FROM chats UNION ALL SELECT id, user_b_id, created_at FROM chats;
UPDATE chat_members cm SET delivered_message_id = r.last_read_message_id
  FROM chat_reads r WHERE r.chat_id = cm.chat_id AND r.user_id = cm.user_id;

-- Keeps membership right for every direct/secret chat, whichever code path creates it.
CREATE FUNCTION chat_members_from_pair() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.kind <> 'group' THEN
    INSERT INTO chat_members (chat_id, user_id) VALUES (NEW.id, NEW.user_a_id), (NEW.id, NEW.user_b_id)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER chat_members_pair AFTER INSERT ON chats FOR EACH ROW EXECUTE FUNCTION chat_members_from_pair();

ALTER TABLE media DROP CONSTRAINT media_kind_check;
ALTER TABLE media ADD CONSTRAINT media_kind_check CHECK (kind IN ('voice','image','video','file','avatar'));
ALTER TABLE media ALTER COLUMN duration_ms SET DEFAULT 0;
ALTER TABLE media ADD COLUMN width INTEGER;
ALTER TABLE media ADD COLUMN height INTEGER;
ALTER TABLE media ADD COLUMN file_name VARCHAR(200);
ALTER TABLE media ADD COLUMN thumb_key VARCHAR(64);
ALTER TABLE media ADD COLUMN waveform SMALLINT[];
ALTER TABLE users ADD CONSTRAINT users_avatar_fk FOREIGN KEY (avatar_media_id) REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE chats ADD CONSTRAINT chats_avatar_fk FOREIGN KEY (avatar_media_id) REFERENCES media(id) ON DELETE SET NULL;

ALTER TABLE messages ADD COLUMN author_kind VARCHAR(8) NOT NULL DEFAULT 'user' CHECK (author_kind IN ('user','pigeon','system'));
UPDATE messages SET author_kind = 'pigeon' WHERE user_id IS NULL;
ALTER TABLE messages ADD COLUMN client_id VARCHAR(40);
ALTER TABLE messages ADD COLUMN system_event JSONB;
ALTER TABLE messages ADD COLUMN mentions INTEGER[] NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX messages_client_idx ON messages (user_id, client_id) WHERE client_id IS NOT NULL;
ALTER TABLE message_reactions ALTER COLUMN emoji TYPE VARCHAR(32);

CREATE TABLE polls (
  message_id BIGINT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  question VARCHAR(200) NOT NULL, options JSONB NOT NULL,
  multiple BOOLEAN NOT NULL DEFAULT FALSE, closed_at TIMESTAMPTZ
);
CREATE TABLE poll_votes (
  message_id BIGINT NOT NULL REFERENCES polls(message_id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  option_index SMALLINT NOT NULL, PRIMARY KEY (message_id, user_id, option_index)
);

CREATE TABLE web_push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id BIGINT REFERENCES refresh_tokens(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX web_push_user_idx ON web_push_subscriptions (user_id);

-- A shared pigeon must outlive the account that adopted it (groups).
ALTER TABLE pigeons ALTER COLUMN requested_by DROP NOT NULL;
ALTER TABLE pigeons DROP CONSTRAINT pigeons_requested_by_fkey;
ALTER TABLE pigeons ADD CONSTRAINT pigeons_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE pigeons ADD COLUMN xp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pigeons ADD COLUMN scenery VARCHAR(24) NOT NULL DEFAULT 'rooftop';
ALTER TABLE pigeons ADD COLUMN last_petted_at TIMESTAMPTZ;
-- Friends who already chat a lot start with a head start instead of level zero.
UPDATE pigeons p SET xp = LEAST(600, s.n) FROM (
  SELECT chat_id, COUNT(*)::int AS n FROM messages WHERE author_kind = 'user' GROUP BY chat_id
) s WHERE s.chat_id = p.chat_id;

CREATE TABLE pigeon_xp_days (
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  day DATE NOT NULL, source VARCHAR(16) NOT NULL, amount INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, day, source)
);
CREATE TABLE pigeon_errands (
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  day DATE NOT NULL, kind VARCHAR(24) NOT NULL, target INTEGER NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0, completed_at TIMESTAMPTZ, PRIMARY KEY (chat_id, day)
);
CREATE TABLE pigeon_souvenirs (
  id BIGSERIAL PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL, found_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX pigeon_souvenirs_chat_idx ON pigeon_souvenirs (chat_id);
CREATE TABLE pigeon_diary (
  id BIGSERIAL PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL, data JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX pigeon_diary_chat_idx ON pigeon_diary (chat_id, id DESC);
CREATE TABLE game_scores (
  id BIGSERIAL PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game VARCHAR(16) NOT NULL CHECK (game IN ('crumbs','race')),
  score INTEGER NOT NULL CHECK (score >= 0), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX game_scores_board_idx ON game_scores (chat_id, game, created_at);
CREATE TABLE postcards (
  message_id BIGINT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  design VARCHAR(24) NOT NULL, departs_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  arrives_at TIMESTAMPTZ NOT NULL, landed_at TIMESTAMPTZ, souvenir VARCHAR(24)
);
CREATE INDEX postcards_flying_idx ON postcards (arrives_at) WHERE landed_at IS NULL;

CREATE TABLE secret_chats (
  chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  requester_key TEXT NOT NULL, accepter_key TEXT,
  requester_session BIGINT REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  accepter_session BIGINT REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  closed_at TIMESTAMPTZ
);
CREATE TABLE secret_envelopes (
  id BIGSERIAL PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES secret_chats(chat_id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  counter INTEGER NOT NULL, nonce TEXT NOT NULL, ciphertext TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (chat_id, sender_id, counter)
);
`;
