import { query } from './db';
import { isUserFocusedOn } from './realtime';

type PushPayload = {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  badge?: number;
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
      'SELECT token FROM push_tokens WHERE user_id = $1',
      [userId],
    );
    const messages = rows
      .map((r) => r.token)
      .filter((token) => /^Expo(nent)?PushToken\[.+\]$/.test(token))
      .map((token) => ({
        to: token,
        title: payload.title,
        body: payload.body,
        data: payload.data ?? {},
        sound: 'default',
        ...(payload.badge !== undefined ? { badge: payload.badge } : {}),
      }));
    if (messages.length === 0) return;
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.warn('[push] expo responded', res.status);
    }
  } catch (err) {
    console.warn('[push] failed:', (err as Error).message);
  }
}
