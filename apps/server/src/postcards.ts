import type pg from 'pg';
import { z } from 'zod';
import {
  drawSouvenir,
  POSTCARD_DESIGNS,
  POSTCARD_FLIGHTS_S,
  postcardXp,
  SOUVENIRS,
  type PostcardDesign,
} from '@pigeon/shared';
import { fetchMessageForViewers, getChatRow, memberIds, type ChatRow } from './chat-service';
import { query, tx } from './db';
import { badRequest, conflict } from './errors';
import { emitMessageUpdated } from './events';
import { addDiary, awayUntil, chatBlocked, emitProgress, lockActivePigeon, pigeonName, publishActivity, recordActivity, type ActivityResult } from './progress';
import { notifyUsers } from './push';
import { isOnline, sendToUser } from './realtime';

export type PostcardInput = { design: PostcardDesign; flightSeconds: number };

const postcardSchema = z.object({
  design: z.enum(POSTCARD_DESIGNS),
  flightSeconds: z.number().refine((s) => (POSTCARD_FLIGHTS_S as readonly number[]).includes(s)),
});

export function parsePostcard(input: unknown): PostcardInput {
  const result = postcardSchema.safeParse(input);
  if (!result.success) throw badRequest('postcard.invalid');
  return result.data;
}

/** Attaches a flight to a message that was just inserted in the same transaction. Publish the result after the commit. */
export async function insertPostcard(client: pg.PoolClient, messageId: number, p: PostcardInput): Promise<ActivityResult> {
  const { rows: [message] } = await client.query<{ chat_id: number; user_id: number }>(
    'SELECT chat_id, user_id FROM messages WHERE id = $1',
    [messageId],
  );
  if (!message) throw badRequest('postcard.invalid');
  // One pigeon, one card, whoever sent it. The lock also serialises two cards sent at the same moment.
  const pigeon = await lockActivePigeon(client, message.chat_id);
  if (!pigeon) throw conflict('postcard.no_pigeon');
  if (await awayUntil(client, message.chat_id)) throw conflict('postcard.already_flying');
  // Before the take-off: an errand asking for a postcard is swapped as soon as the pigeon is out.
  const activity = await recordActivity(client, pigeon, { errands: ['send_postcard'] });
  await client.query(
    'INSERT INTO postcards (message_id, design, arrives_at) VALUES ($1, $2, NOW() + make_interval(secs => $3))',
    [messageId, p.design, p.flightSeconds],
  );
  // With disappearing messages on, the countdown starts at landing: otherwise the card would vanish mid-air.
  await client.query(
    'UPDATE messages SET expires_at = expires_at + make_interval(secs => $2) WHERE id = $1 AND expires_at IS NOT NULL',
    [messageId, p.flightSeconds],
  );
  return activity;
}

type Landing = { chatId: number; senderId: number | null; pigeonName: string; activity: ActivityResult | null } | null;

async function land(messageId: number): Promise<Landing> {
  return tx(async (client) => {
    // Message before postcard, the order used when a message is deleted, so the two cannot deadlock.
    await client.query('SELECT 1 FROM messages WHERE id = $1 FOR NO KEY UPDATE', [messageId]);
    // Claiming the row is what makes a second tick (or a second server) skip it.
    const { rows: [card] } = await client.query<{ design: PostcardDesign; flight: number }>(
      `UPDATE postcards SET landed_at = NOW()
        WHERE message_id = (SELECT message_id FROM postcards WHERE message_id = $1 AND landed_at IS NULL FOR UPDATE SKIP LOCKED)
       RETURNING design, EXTRACT(EPOCH FROM arrives_at - departs_at)::int AS flight`,
      [messageId],
    );
    if (!card) return null;
    const { rows: [message] } = await client.query<{ chat_id: number; user_id: number | null; gone: boolean }>(
      'SELECT chat_id, user_id, (deleted_at IS NOT NULL OR expired_at IS NOT NULL) AS gone FROM messages WHERE id = $1',
      [messageId],
    );
    if (!message || message.gone) return null;
    const pigeon = await lockActivePigeon(client, message.chat_id);
    const { rows: souvenirRows } = await client.query<{ kind: string }>(
      'SELECT DISTINCT kind FROM pigeon_souvenirs WHERE chat_id = $1',
      [message.chat_id],
    );
    const owned = souvenirRows.map((r) => r.kind);
    const souvenir = drawSouvenir(owned, card.flight);
    await client.query('UPDATE postcards SET souvenir = $2 WHERE message_id = $1', [messageId, souvenir]);
    await client.query('UPDATE messages SET updated_at = NOW() WHERE id = $1', [messageId]);
    await client.query('INSERT INTO pigeon_souvenirs (chat_id, kind) VALUES ($1, $2)', [message.chat_id, souvenir]);
    const name = pigeonName(pigeon ?? { name: null });
    await addDiary(client, message.chat_id, 'postcard', {
      pigeonName: name, design: card.design, flightSeconds: card.flight, souvenir, senderId: message.user_id,
    });
    if (!owned.includes(souvenir) && owned.length + 1 === SOUVENIRS.length) {
      await addDiary(client, message.chat_id, 'collection', { pigeonName: name, count: SOUVENIRS.length });
    }
    const activity = pigeon
      ? await recordActivity(client, pigeon, { source: 'postcard', amount: postcardXp(card.flight) })
      : null;
    return { chatId: message.chat_id, senderId: message.user_id, pigeonName: name, activity };
  });
}

async function notifyLanding(chat: ChatRow, senderId: number | null, name: string): Promise<void> {
  const people = await query<{ id: number; locale: string }>(
    `SELECT u.id, u.locale FROM chat_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.chat_id = $1 AND cm.left_at IS NULL AND u.notify_messages
        AND (cm.muted_until IS NULL OR cm.muted_until <= NOW()) AND u.id IS DISTINCT FROM $2`,
    [chat.id, senderId],
  );
  await notifyUsers(new Map(people.map((person) => [person.id, {
    title: name,
    body: person.locale === 'it' ? '📮 Volo finito! C\'è una cartolina per te.' : '📮 Flight over! There is a postcard for you.',
    data: { chatId: chat.id },
  }])), chat.id);
}

/** Lands every postcard whose flight is over. State lives in the database, so restarts lose nothing. */
export async function runPostcardTick(): Promise<void> {
  const due = await query<{ message_id: number }>(
    'SELECT message_id FROM postcards WHERE landed_at IS NULL AND arrives_at <= NOW() ORDER BY arrives_at LIMIT 100',
  );
  for (const { message_id: messageId } of due) {
    try {
      const landing = await land(messageId);
      if (!landing) continue;
      const chat = await getChatRow(landing.chatId);
      if (!chat) continue;
      const views = await fetchMessageForViewers(messageId, (await memberIds(chat.id)).filter(isOnline));
      for (const [uid, message] of views) sendToUser(uid, { type: 'postcard:landed', chatId: chat.id, message });
      // v1 clients do not know postcard:landed but do refresh on message:updated.
      await emitMessageUpdated(chat, messageId);
      if (landing.activity?.changed) await publishActivity(landing.activity);
      // Back in the nest, even when today's points are used up.
      else await emitProgress(chat.id);
      // Not awaited: when the push service is slow, the next postcards still land on time.
      if (!(await chatBlocked(chat))) {
        notifyLanding(chat, landing.senderId, landing.pigeonName)
          .catch((err: Error) => console.warn('[postcards] push failed for message', messageId, err.message));
      }
    } catch (err) {
      console.warn('[postcards] landing failed for message', messageId, (err as Error).message);
    }
  }
}
