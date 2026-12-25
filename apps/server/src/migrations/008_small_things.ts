// The answer the pigeon pecked in a poll, chats somebody wants to come back to, and what slow queries were missing.
export const MIGRATION_008 = `
ALTER TABLE polls ADD COLUMN pigeon_pick SMALLINT;
ALTER TABLE chat_members ADD COLUMN marked_unread BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX messages_chat_time_idx ON messages (chat_id, created_at);
CREATE INDEX messages_chat_media_idx ON messages (chat_id, id) WHERE media_id IS NOT NULL;
CREATE INDEX game_scores_user_idx ON game_scores (user_id, game, created_at);
`;
