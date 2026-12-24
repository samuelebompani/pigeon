import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { GROUP_DESCRIPTION_MAX, GROUP_MAX_MEMBERS, GROUP_TITLE_MAX } from '@pigeon/shared';
import { displayNameOf, type AppEnv } from './auth';
import { fetchMembers, requireRole, type ChatAccess, type ChatRow } from './chat-service';
import { exec, tx } from './db';
import { badRequest, tooMany } from './errors';
import { emitChatUpdated, emitMessageNew } from './events';
import { addMembers, createGroup, joinByInvite, newInviteCode, previewInvite, removeMember, setRole } from './group-service';
import { cleanLine, intParam, jsonBody, loadChat, MAX_ID, parseBody } from './http';
import { assertOwnAvatar, releaseMedia } from './media-store';
import { insertSystemMessage } from './message-service';
import { recordHit, withinLimit } from './ratelimit';

const usernames = z.array(z.string().trim().min(1).max(40)).max(GROUP_MAX_MEMBERS);

async function loadGroup(c: Context<AppEnv>): Promise<ChatAccess> {
  const access = await loadChat(c);
  if (access.chat.kind !== 'group') throw badRequest('group.only');
  return access;
}

function cleanTitle(raw: string): string {
  const title = cleanLine(raw);
  if (title === '' || title.length > GROUP_TITLE_MAX) throw badRequest('group.title_invalid');
  return title;
}

/** Every one of these pushes to other people's phones. */
function limitGroupActions(userId: number): void {
  const key = `group:${userId}`;
  if (!withinLimit(key, 60, 3600_000)) throw tooMany();
  recordHit(key);
}

export function registerGroupRoutes(api: Hono<AppEnv>): void {
  api.post('/api/chats/group', async (c) => {
    const user = c.get('user');
    const body = parseBody(z.object({ title: z.string().max(500), usernames }), await jsonBody(c));
    const title = cleanTitle(body.title);
    limitGroupActions(user.id);
    return c.json({ chatId: (await createGroup(user, title, body.usernames)).id }, 201);
  });

  api.patch('/api/chats/:id/group', async (c) => {
    const user = c.get('user');
    const { chat, member } = await loadGroup(c);
    requireRole(member, 'owner', 'admin');
    const body = parseBody(z.object({
      title: z.string().max(500).optional(),
      description: z.string().max(2000).optional(),
      avatarMediaId: z.number().int().positive().max(MAX_ID).nullable().optional(),
    }), await jsonBody(c));
    const title = body.title === undefined ? null : cleanTitle(body.title);
    const description = body.description?.trim() ?? null;
    if (description !== null && description.length > GROUP_DESCRIPTION_MAX) throw badRequest('group.description_invalid');
    const newAvatar = body.avatarMediaId !== undefined && body.avatarMediaId !== chat.avatar_media_id;
    if (newAvatar && body.avatarMediaId) await assertOwnAvatar(body.avatarMediaId, user.id);
    limitGroupActions(user.id);

    const { updated, messageId } = await tx(async (client) => {
      const { rows } = await client.query<ChatRow>(
        `UPDATE chats SET title = COALESCE($2, title), description = COALESCE($3, description),
                avatar_media_id = CASE WHEN $4 THEN $5::bigint ELSE avatar_media_id END
          WHERE id = $1 RETURNING *`,
        [chat.id, title, description, newAvatar, body.avatarMediaId ?? null],
      );
      const renamed = title !== null && title !== chat.title;
      return {
        updated: rows[0],
        messageId: renamed
          ? await insertSystemMessage(client, chat.id, { kind: 'title_changed', actorId: user.id, actorName: displayNameOf(user), title })
          : null,
      };
    });
    if (newAvatar) await releaseMedia([chat.avatar_media_id]);
    if (messageId !== null) await emitMessageNew(updated, messageId);
    await emitChatUpdated(updated);
    return c.json({ ok: true });
  });

  api.get('/api/chats/:id/members', async (c) => {
    const { chat } = await loadChat(c);
    return c.json({ members: await fetchMembers(chat.id, c.get('user').id) });
  });

  api.post('/api/chats/:id/members', async (c) => {
    const user = c.get('user');
    const { chat, member } = await loadGroup(c);
    requireRole(member, 'owner', 'admin');
    const body = parseBody(z.object({ usernames: usernames.min(1) }), await jsonBody(c));
    limitGroupActions(user.id);
    await addMembers(user, chat, body.usernames);
    return c.json({ members: await fetchMembers(chat.id, user.id) });
  });

  api.patch('/api/chats/:id/members/:userId', async (c) => {
    const user = c.get('user');
    const { chat } = await loadGroup(c);
    const body = parseBody(z.object({ role: z.enum(['owner', 'admin', 'member']) }), await jsonBody(c));
    await setRole(user, chat, intParam(c.req.param('userId'), 'group.member_not_found'), body.role);
    return c.json({ members: await fetchMembers(chat.id, user.id) });
  });

  api.delete('/api/chats/:id/members/:userId', async (c) => {
    const { chat } = await loadGroup(c);
    await removeMember(c.get('user'), chat, intParam(c.req.param('userId'), 'group.member_not_found'));
    return c.json({ ok: true });
  });

  // --- Invite links -------------------------------------------------------------

  api.post('/api/chats/:id/invite/reset', async (c) => {
    const { chat, member } = await loadGroup(c);
    requireRole(member, 'owner', 'admin');
    const inviteCode = newInviteCode();
    await exec('UPDATE chats SET invite_code = $1 WHERE id = $2', [inviteCode, chat.id]);
    await emitChatUpdated(chat);
    return c.json({ inviteCode });
  });

  const limitInvites = (userId: number) => {
    if (!withinLimit(`invite:${userId}`, 60, 3600_000)) throw tooMany();
    recordHit(`invite:${userId}`);
  };

  api.get('/api/invites/:code', async (c) => {
    const user = c.get('user');
    limitInvites(user.id);
    return c.json({ invite: await previewInvite(c.req.param('code'), user.id) });
  });

  api.post('/api/invites/:code/join', async (c) => {
    const user = c.get('user');
    limitInvites(user.id);
    return c.json({ chatId: await joinByInvite(user, c.req.param('code')) });
  });
}
