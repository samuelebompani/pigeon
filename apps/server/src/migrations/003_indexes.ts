// Foreign keys and lookups that would otherwise scan whole tables once chats get long.
export const MIGRATION_003 = `
-- Every message delete checks who replied to it, bookmarked it, pinned it or reported it.
CREATE INDEX messages_reply_idx ON messages (reply_to_id) WHERE reply_to_id IS NOT NULL;
CREATE INDEX message_bookmarks_message_idx ON message_bookmarks (message_id);
CREATE INDEX chat_pins_message_idx ON chat_pins (message_id);
CREATE INDEX reports_message_idx ON reports (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX web_push_session_idx ON web_push_subscriptions (session_id);
`;
