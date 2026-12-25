import { endSessions, type UserRow } from './auth';
import { query, tx } from './db';
import { emitToChat } from './events';
import { lockGroup, passOwnership } from './group-service';
import { deleteMediaFiles } from './media';
import { releasePendingPigeon } from './pigeon-service';
import { disconnectUser, sendToUsers } from './realtime';

/**
 * Erases an account and what it wrote. Direct and secret chats go with it (as in v1); groups
 * go on without it, keeping their pigeon, their owner and everybody else's messages.
 */
export async function deleteAccount(user: UserRow): Promise<void> {
  // An adoption nobody is waiting for any more would keep its pigeon reserved.
  const requests = await query<{ chat_id: number }>('SELECT chat_id FROM pigeon_requests WHERE requested_by = $1', [user.id]);
  for (const { chat_id: chatId } of requests) await releasePendingPigeon(chatId);
  const result = await tx(async (client) => {
    // Nothing new of theirs (a group, a photo) can appear while the lists below are read.
    await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [user.id]);
    const pairs = await client.query<{ id: number; other: number; kind: string }>(
      `SELECT id, kind, CASE WHEN user_a_id = $1 THEN user_b_id ELSE user_a_id END AS other
         FROM chats WHERE kind <> 'group' AND (user_a_id = $1 OR user_b_id = $1)`,
      [user.id],
    );
    const groups = await client.query<{ id: number }>(
      `SELECT c.id FROM chats c JOIN chat_members cm ON cm.chat_id = c.id
        WHERE c.kind = 'group' AND cm.user_id = $1 ORDER BY c.id`,
      [user.id],
    );
    // The registry outlives the chats, but the names people gave in there do not.
    await client.query(
      `UPDATE pigeon_registry SET name = 'Piccione', updated_at = NOW()
        WHERE id IN (SELECT p.registry_id FROM pigeons p WHERE p.chat_id = ANY($1::int[]))`,
      [pairs.rows.map((pair) => pair.id)],
    );
    // The slow part, every message of every chat, comes before the groups are locked: whoever writes in one of them
    // waits from there on, and each one waiting holds a database connection.
    await client.query('DELETE FROM chats WHERE id = ANY($1::int[])', [pairs.rows.map((pair) => pair.id)]);
    const remaining: number[] = [];
    for (const { id } of groups.rows) {
      const members = await lockGroup(client, id);
      const heir = await passOwnership(client, id, members, user.id);
      if (!heir) {
        // Nobody else is in there, so nobody else can miss it.
        await client.query('DELETE FROM chats WHERE id = $1', [id]);
        continue;
      }
      remaining.push(id);
      await client.query('UPDATE chat_pins SET pinned_by = $1 WHERE chat_id = $2 AND pinned_by = $3', [heir.user_id, id, user.id]);
      // The group picture stays even if the person who uploaded it leaves.
      await client.query(
        'UPDATE media SET user_id = $1 WHERE user_id = $2 AND id = (SELECT avatar_media_id FROM chats WHERE id = $3)',
        [heir.user_id, user.id, id],
      );
    }
    await client.query('DELETE FROM messages WHERE user_id = $1 AND chat_id = ANY($2::int[])', [user.id, remaining]);
    await client.query(
      `UPDATE messages SET system_event = jsonb_set(system_event, '{actorName}', '"—"')
        WHERE chat_id = ANY($2::int[]) AND author_kind = 'system' AND system_event->>'actorId' = $1::text`,
      [user.id, remaining],
    );
    await client.query(
      `UPDATE messages m SET system_event = m.system_event || (
          SELECT jsonb_build_object('targets', jsonb_agg(t.person ORDER BY t.place), 'targetName', string_agg(t.person->>'name', ', ' ORDER BY t.place))
            FROM (SELECT CASE WHEN p.person->>'id' = $1::text THEN jsonb_set(p.person, '{name}', '"—"') ELSE p.person END AS person, p.place
                    FROM jsonb_array_elements(m.system_event->'targets') WITH ORDINALITY AS p(person, place)) t)
        WHERE m.chat_id = ANY($2::int[]) AND m.author_kind = 'system'
          AND m.system_event->'targets' @> jsonb_build_array(jsonb_build_object('id', $1::text::int))`,
      [user.id, remaining],
    );
    // A photo somebody else forwarded is part of their message now: hand the file over.
    await client.query(
      `UPDATE media md SET user_id = keeper.user_id
         FROM (SELECT DISTINCT ON (m.media_id) m.media_id, m.user_id
                 FROM messages m JOIN chats c ON c.id = m.chat_id
                WHERE m.media_id IN (SELECT id FROM media WHERE user_id = $1) AND m.user_id <> $1
                  AND (c.kind = 'group' OR (c.user_a_id <> $1 AND c.user_b_id <> $1))
                ORDER BY m.media_id, m.id) keeper
        WHERE md.id = keeper.media_id`,
      [user.id],
    );
    const files = await client.query<{ storage_key: string; thumb_key: string | null }>(
      'SELECT storage_key, thumb_key FROM media WHERE user_id = $1',
      [user.id],
    );
    await endSessions(client, user.id);
    await client.query('DELETE FROM users WHERE id = $1', [user.id]);
    return { pairs: pairs.rows, groups: remaining, files: files.rows };
  });

  disconnectUser(user.id);
  await deleteMediaFiles(result.files.flatMap((file) => [file.storage_key, file.thumb_key]));
  for (const pair of result.pairs) {
    const opts = { v2Only: pair.kind !== 'direct' };
    sendToUsers([pair.other], { type: 'chat:removed', chatId: pair.id }, opts);
    sendToUsers([pair.other], { type: 'chat:updated', chatId: pair.id }, opts);
  }
  for (const chatId of result.groups) {
    await emitToChat(chatId, { type: 'chat:members', chatId });
    await emitToChat(chatId, { type: 'chat:updated', chatId });
  }
}
