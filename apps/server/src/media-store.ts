// Rows of the media table: who may see a file, how much an account stores, when a file can go.
import { config } from './config';
import { one, query, tx } from './db';
import { ApiError, badRequest, tooMany } from './errors';
import { deleteMediaFiles, freeDiskBytes, type MediaRow } from './media';

const MAX_PARALLEL_UPLOADS = 4;
/** Bytes announced by uploads still in progress, so parallel ones cannot jump the quota together. */
const inFlight = new Map<number, number[]>();

/** Refuses an upload that does not fit. Call the returned function when it is over. */
export async function reserveUpload(userId: number, bytes: number): Promise<() => void> {
  const mine = inFlight.get(userId) ?? [];
  if (mine.length >= MAX_PARALLEL_UPLOADS) throw tooMany('common.rate_limited');
  mine.push(bytes);
  inFlight.set(userId, mine);
  const release = () => {
    mine.splice(mine.indexOf(bytes), 1);
    if (mine.length === 0 && inFlight.get(userId) === mine) inFlight.delete(userId);
  };
  try {
    const [free, used] = await Promise.all([
      freeDiskBytes(),
      one<{ bytes: number }>('SELECT COALESCE(SUM(size_bytes::bigint + thumb_bytes), 0)::bigint AS bytes FROM media WHERE user_id = $1', [userId]),
    ]);
    const everybody = [...inFlight.values()].flat().reduce((sum, n) => sum + n, 0);
    if (free - everybody < config.mediaMinFreeBytes) throw new ApiError(507, 'media.disk_full');
    if ((used?.bytes ?? 0) + mine.reduce((sum, n) => sum + n, 0) > config.mediaQuotaBytes) {
      throw new ApiError(413, 'media.quota_exceeded');
    }
  } catch (err) {
    release();
    throw err;
  }
  return release;
}

/** The file, if the viewer uploaded it or can still see a message carrying it. Avatars are public to users. */
export async function mediaForViewer(mediaId: number, viewerId: number): Promise<MediaRow | null> {
  return one<MediaRow>(
    `SELECT md.* FROM media md
      WHERE md.id = $1 AND (md.kind = 'avatar' OR md.user_id = $2 OR EXISTS (
        SELECT 1 FROM messages m
          JOIN chat_members cm ON cm.chat_id = m.chat_id AND cm.user_id = $2 AND cm.left_at IS NULL
         WHERE m.media_id = md.id AND m.id >= cm.visible_from_id AND m.deleted_at IS NULL
           AND m.expired_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > NOW())))`,
    [mediaId, viewerId],
  );
}

/** Deletes files nobody uses any more; forwarded copies and avatars in use are kept. */
export async function releaseMedia(mediaIds: Array<number | null>): Promise<void> {
  const ids = mediaIds.filter((id): id is number => id !== null);
  if (ids.length === 0) return;
  const rows = await tx(async (client) => {
    // Locked first, checked after: the check must see a forward that was being written while this waited.
    await client.query('SELECT 1 FROM media WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [ids]);
    return (await client.query<{ storage_key: string; thumb_key: string | null }>(
    `DELETE FROM media md
      WHERE md.id = ANY($1::bigint[])
        AND NOT EXISTS (SELECT 1 FROM messages WHERE media_id = md.id)
        AND NOT EXISTS (SELECT 1 FROM users WHERE avatar_media_id = md.id)
        AND NOT EXISTS (SELECT 1 FROM chats WHERE avatar_media_id = md.id)
      RETURNING storage_key, thumb_key`,
      [ids],
    )).rows;
  });
  await deleteMediaFiles(rows.flatMap((row) => [row.storage_key, row.thumb_key]));
}

export async function assertOwnAvatar(mediaId: number, userId: number): Promise<void> {
  const row = await one("SELECT 1 FROM media WHERE id = $1 AND user_id = $2 AND kind = 'avatar'", [mediaId, userId]);
  if (!row) throw badRequest('media.invalid');
}
