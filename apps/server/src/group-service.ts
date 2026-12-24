import crypto from 'node:crypto';
import type pg from 'pg';
import { GROUP_MAX_MEMBERS, type InvitePreview, type MemberRole, type SystemEvent } from '@pigeon/shared';
import { avatarUrl, displayNameOf, type UserRow } from './auth';
import { getChatRow, type ChatRow, type MemberRow } from './chat-service';
import { one, query, tx } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { emitMessageNew, emitToChat } from './events';
import { insertSystemMessage, runInBackground } from './message-service';
import { notifyUsers } from './push';
import { sendToUser } from './realtime';

export const newInviteCode = () => crypto.randomBytes(16).toString('base64url');

type Contact = { id: number; username: string; display_name: string | null; locale: string; notify_messages: boolean };

/** Resolves usernames to people the user has an open, unblocked chat with. Anybody else is refused. */
async function findContacts(userId: number, usernames: string[]): Promise<Contact[]> {
  const wanted = [...new Set(usernames.map((name) => name.trim().toLowerCase()))];
  const rows = await query<Contact>(
    `SELECT u.id, u.username, u.display_name, u.locale, u.notify_messages
       FROM users u
       JOIN chats c ON c.kind = 'direct' AND c.status = 'accepted'
        AND c.user_a_id = LEAST(u.id, $1) AND c.user_b_id = GREATEST(u.id, $1)
      WHERE LOWER(u.username) = ANY($2::text[]) AND u.id <> $1
        AND NOT EXISTS (SELECT 1 FROM blocks b
              WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))`,
    [userId, wanted],
  );
  const missing = wanted.find((name) => !rows.some((row) => row.username.toLowerCase() === name));
  // One answer for unknown, blocked and never-met people, so blocks are not revealed.
  if (missing) throw forbidden('group.not_contact', missing);
  return rows;
}

/** Locks the group so member counts, roles and system messages stay consistent. */
async function lockGroup(client: pg.PoolClient, chatId: number): Promise<MemberRow[]> {
  await client.query("SELECT 1 FROM chats WHERE id = $1 AND kind = 'group' FOR UPDATE", [chatId]);
  const { rows } = await client.query<MemberRow>(
    'SELECT * FROM chat_members WHERE chat_id = $1 AND left_at IS NULL ORDER BY joined_at, user_id',
    [chatId],
  );
  return rows;
}

/** Newcomers see the chat from `visibleFrom` on; people coming back start over. */
async function insertMembers(client: pg.PoolClient, chatId: number, userIds: number[], role: MemberRole, visibleFrom: number): Promise<void> {
  await client.query(
    `INSERT INTO chat_members (chat_id, user_id, role, visible_from_id)
     SELECT $1, unnest($2::int[]), $3, $4
     ON CONFLICT (chat_id, user_id) DO UPDATE
       SET left_at = NULL, role = EXCLUDED.role, joined_at = NOW(), visible_from_id = EXCLUDED.visible_from_id,
           muted_until = NULL, archived = FALSE, pinned_at = NULL, delivered_message_id = 0`,
    [chatId, userIds, role, visibleFrom],
  );
}

async function announceMembers(chat: ChatRow, systemMessageId: number | null): Promise<void> {
  if (systemMessageId !== null) await emitMessageNew(chat, systemMessageId);
  await emitToChat(chat.id, { type: 'chat:members', chatId: chat.id });
}

function notifyAdded(chat: ChatRow, actor: UserRow, added: Contact[]): void {
  const payloads = new Map(added.filter((contact) => contact.notify_messages).map((contact) => [contact.id, {
    title: chat.title ?? 'Pigeon',
    body: contact.locale === 'it' ? `${displayNameOf(actor)} ti ha fatto entrare nel gruppo` : `${displayNameOf(actor)} added you to the group`,
    data: { chatId: chat.id },
  }]));
  runInBackground('push', notifyUsers(payloads, chat.id));
}

export async function createGroup(owner: UserRow, title: string, usernames: string[]): Promise<ChatRow> {
  const contacts = await findContacts(owner.id, usernames);
  if (contacts.length + 1 > GROUP_MAX_MEMBERS) throw badRequest('group.full');
  const { chat, messageId } = await tx(async (client) => {
    const { rows } = await client.query<ChatRow>(
      `INSERT INTO chats (kind, title, status, requested_by, accepted_at, invite_code)
       VALUES ('group', $1, 'accepted', $2, NOW(), $3) RETURNING *`,
      [title, owner.id, newInviteCode()],
    );
    await insertMembers(client, rows[0].id, [owner.id], 'owner', 0);
    if (contacts.length > 0) await insertMembers(client, rows[0].id, contacts.map((contact) => contact.id), 'member', 0);
    const event: SystemEvent = { kind: 'group_created', actorId: owner.id, actorName: displayNameOf(owner) };
    return { chat: rows[0], messageId: await insertSystemMessage(client, rows[0].id, event) };
  });
  await emitToChat(chat.id, { type: 'chat:updated', chatId: chat.id });
  await emitMessageNew(chat, messageId);
  notifyAdded(chat, owner, contacts);
  return chat;
}

export async function addMembers(actor: UserRow, chat: ChatRow, usernames: string[]): Promise<void> {
  const contacts = await findContacts(actor.id, usernames);
  const { added, messageId } = await tx(async (client) => {
    const members = await lockGroup(client, chat.id);
    const newcomers = contacts.filter((contact) => !members.some((member) => member.user_id === contact.id));
    if (newcomers.length === 0) return { added: [], messageId: null };
    if (members.length + newcomers.length > GROUP_MAX_MEMBERS) throw conflict('group.full');
    const id = await insertSystemMessage(client, chat.id, {
      kind: 'member_added',
      actorId: actor.id,
      actorName: displayNameOf(actor),
      targetName: newcomers.map(displayNameOf).join(', '),
    });
    await insertMembers(client, chat.id, newcomers.map((contact) => contact.id), 'member', id);
    return { added: newcomers, messageId: id };
  });
  if (added.length === 0) return;
  for (const contact of added) sendToUser(contact.id, { type: 'chat:updated', chatId: chat.id }, { v2Only: true });
  await announceMembers(chat, messageId);
  notifyAdded(chat, actor, added);
}

/** The next owner: the longest-serving admin, or else the longest-serving member. */
function successorOf(members: MemberRow[], leavingId: number): MemberRow | undefined {
  const rest = members.filter((member) => member.user_id !== leavingId);
  return rest.find((member) => member.role === 'admin') ?? rest[0];
}

/** Makes sure the group still has an owner once `leavingId` is gone. Call with the group locked. */
export async function passOwnership(client: pg.PoolClient, chatId: number, members: MemberRow[], leavingId: number): Promise<MemberRow | undefined> {
  const successor = successorOf(members, leavingId);
  const leaving = members.find((member) => member.user_id === leavingId);
  if (successor && leaving?.role === 'owner') {
    await client.query("UPDATE chat_members SET role = 'owner' WHERE chat_id = $1 AND user_id = $2", [chatId, successor.user_id]);
  }
  return successor;
}
export { lockGroup };

/** Leaving (actor = target) or being removed by an admin. */
export async function removeMember(actor: UserRow, chat: ChatRow, targetId: number): Promise<void> {
  const leaving = actor.id === targetId;
  const messageId = await tx(async (client) => {
    const members = await lockGroup(client, chat.id);
    const me = members.find((member) => member.user_id === actor.id);
    const target = members.find((member) => member.user_id === targetId);
    if (!me) throw notFound('chat.not_found');
    if (!leaving && me.role === 'member') throw forbidden('group.admin_required');
    if (!target) throw notFound('group.member_not_found');
    if (!leaving && target.role !== 'member' && me.role !== 'owner') throw forbidden('group.owner_required');
    const { rows: [user] } = await client.query<UserRow>('SELECT * FROM users WHERE id = $1', [targetId]);
    await passOwnership(client, chat.id, members, targetId);
    await client.query(
      `UPDATE chat_members SET left_at = NOW(), role = 'member', pinned_at = NULL, archived = FALSE
        WHERE chat_id = $1 AND user_id = $2`,
      [chat.id, targetId],
    );
    if (!leaving) {
      // Otherwise the old link would let them straight back in.
      await client.query('UPDATE chats SET invite_code = $1 WHERE id = $2', [newInviteCode(), chat.id]);
    }
    return insertSystemMessage(client, chat.id, leaving
      ? { kind: 'left', actorId: actor.id, actorName: displayNameOf(actor) }
      : { kind: 'member_removed', actorId: actor.id, actorName: displayNameOf(actor), targetName: displayNameOf(user) });
  });
  sendToUser(targetId, { type: 'chat:removed', chatId: chat.id }, { v2Only: true });
  await announceMembers(chat, messageId);
}

/** Making somebody else the owner turns the current one into an admin. */
export async function setRole(actor: UserRow, chat: ChatRow, targetId: number, role: MemberRole): Promise<void> {
  await tx(async (client) => {
    const members = await lockGroup(client, chat.id);
    if (members.find((member) => member.user_id === actor.id)?.role !== 'owner') throw forbidden('group.owner_required');
    if (!members.some((member) => member.user_id === targetId)) throw notFound('group.member_not_found');
    if (targetId === actor.id) throw badRequest('group.owner_must_transfer');
    const update = 'UPDATE chat_members SET role = $1 WHERE chat_id = $2 AND user_id = $3';
    if (role === 'owner') await client.query(update, ['admin', chat.id, actor.id]);
    await client.query(update, [role, chat.id, targetId]);
  });
  await announceMembers(chat, null);
}

async function chatByInvite(code: string): Promise<ChatRow> {
  if (!/^[\w-]{1,64}$/.test(code)) throw notFound('group.invite_invalid');
  const chat = await one<ChatRow>("SELECT * FROM chats WHERE invite_code = $1 AND kind = 'group'", [code]);
  if (!chat) throw notFound('group.invite_invalid');
  return chat;
}

export async function previewInvite(code: string, viewerId: number): Promise<InvitePreview> {
  const chat = await chatByInvite(code);
  const row = await one<{ members: number; mine: boolean }>(
    'SELECT COUNT(*)::int AS members, COALESCE(BOOL_OR(user_id = $2), FALSE) AS mine FROM chat_members WHERE chat_id = $1 AND left_at IS NULL',
    [chat.id, viewerId],
  );
  return {
    title: chat.title ?? '',
    description: chat.description,
    avatarUrl: avatarUrl(chat.avatar_media_id, viewerId),
    memberCount: row?.members ?? 0,
    alreadyMember: row?.mine ?? false,
    chatId: row?.mine ? chat.id : null,
  };
}

export async function joinByInvite(user: UserRow, code: string): Promise<number> {
  const { id: chatId } = await chatByInvite(code);
  const messageId = await tx(async (client) => {
    const members = await lockGroup(client, chatId);
    // The link may have been reset (say, by a removal) while we waited for the lock.
    const { rowCount } = await client.query('SELECT 1 FROM chats WHERE id = $1 AND invite_code = $2', [chatId, code]);
    if (rowCount !== 1) throw notFound('group.invite_invalid');
    if (members.some((member) => member.user_id === user.id)) return null;
    if (members.length >= GROUP_MAX_MEMBERS) throw conflict('group.full');
    const name = displayNameOf(user);
    const id = await insertSystemMessage(client, chatId, { kind: 'member_joined', actorId: user.id, actorName: name, targetName: name });
    // Everybody left at some point: whoever comes back through the link takes over.
    await insertMembers(client, chatId, [user.id], members.length === 0 ? 'owner' : 'member', id);
    return id;
  });
  const chat = await getChatRow(chatId);
  if (chat && messageId !== null) await announceMembers(chat, messageId);
  return chatId;
}
