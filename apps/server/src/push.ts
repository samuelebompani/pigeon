import { exec, query } from './db';
import { isUserFocusedOn } from './realtime';

type PushPayload = {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  badge?: number;
};

type ExpoTicket = {
  status?: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
};

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/**
 * Sends a notification to every Expo push token of the user, unless they
 * currently have that chat open in the foreground. Never throws: push is
 * best-effort and must not break message delivery.
 */
export async function notifyUser(userId: number, chatId: number | null, payload: PushPayload): Promise<void> {
  try {
    if (chatId !== null && isUserFocusedOn(userId, chatId)) return;
    const rows = await query<{ token: string }>(
      `SELECT pt.token
         FROM push_tokens pt
         JOIN refresh_tokens rt
           ON rt.id = pt.session_id AND rt.user_id = pt.user_id AND rt.expires_at > NOW()
        WHERE pt.user_id = $1`,
      [userId],
    );
    const tokens = rows
      .map((r) => r.token)
      .filter((token) => /^Expo(nent)?PushToken\[.+\]$/.test(token));
    if (tokens.length === 0) return;
    const messages = tokens.map((token) => ({
      to: token,
      title: payload.title,
      body: payload.body,
      data: payload.data ?? {},
      sound: 'default',
      priority: 'high',
      // Must match the channel created in the app (apps/mobile/src/push.ts).
      channelId: 'default',
      ...(payload.badge !== undefined ? { badge: payload.badge } : {}),
    }));
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(5000),
    });
    const text = await res.text();
    if (!res.ok) {
      console.warn('[push] expo responded', res.status, text.slice(0, 200));
      return;
    }
    let parsed: { data?: ExpoTicket[] | ExpoTicket } | null = null;
    try {
      parsed = JSON.parse(text) as { data?: ExpoTicket[] | ExpoTicket };
    } catch {
      parsed = null;
    }
    const tickets = Array.isArray(parsed?.data) ? parsed.data : parsed?.data ? [parsed.data] : [];
    const dead: string[] = [];
    tickets.forEach((ticket, index) => {
      if (ticket?.status !== 'error') return;
      const code = ticket.details?.error ?? 'unknown';
      console.warn(`[push] ticket error ${code}:`, ticket.message ?? '');
      if (code === 'DeviceNotRegistered') dead.push(tokens[index]);
    });
    if (dead.length > 0) {
      await exec('DELETE FROM push_tokens WHERE token = ANY($1::text[])', [dead]);
    }
  } catch (err) {
    console.warn('[push] failed:', (err as Error).message);
  }
}
