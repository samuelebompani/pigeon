import https from 'node:https';
// web-push 4 only has named exports; a default import would type-check (v3 types) and crash at boot.
import * as webpush from 'web-push';
import type { WebPushPayload } from '@pigeon/shared';
import { config } from './config';
import { exec, one, query } from './db';
import { assertPublicHost, publicLookup } from './link-preview';
import { isUserFocusedOn } from './realtime';

export type PushPayload = {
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
const EXPO_BATCH = 100; // Expo refuses larger requests
const WEB_PUSH_PARALLEL = 8;
const TIMEOUT_MS = 5000;

/** Sends a notification to one user. Never throws: push must not break message delivery. */
export async function notifyUser(userId: number, chatId: number | null, payload: PushPayload): Promise<void> {
  await notifyUsers(new Map([[userId, payload]]), chatId);
}

/**
 * Sends every user their own notification on all their devices, skipping people who have
 * that chat open in the foreground. Never throws.
 */
export async function notifyUsers(payloads: Map<number, PushPayload>, chatId: number | null): Promise<void> {
  const userIds = [...payloads.keys()].filter((id) => chatId === null || !isUserFocusedOn(id, chatId));
  if (userIds.length === 0) return;
  const results = await Promise.allSettled([sendExpo(userIds, payloads), sendWeb(userIds, payloads, chatId)]);
  for (const result of results) {
    if (result.status === 'rejected') console.warn('[push] failed:', (result.reason as Error).message);
  }
}

// --- Android / iOS app (Expo) -------------------------------------------------

async function sendExpo(userIds: number[], payloads: Map<number, PushPayload>): Promise<void> {
  const rows = await query<{ user_id: number; token: string }>(
    `SELECT pt.user_id, pt.token
       FROM push_tokens pt
       JOIN refresh_tokens rt
         ON rt.id = pt.session_id AND rt.user_id = pt.user_id AND rt.expires_at > NOW()
      WHERE pt.user_id = ANY($1::int[])`,
    [userIds],
  );
  const valid = rows.filter((row) => /^Expo(nent)?PushToken\[.+\]$/.test(row.token));
  for (let start = 0; start < valid.length; start += EXPO_BATCH) {
    await sendExpoBatch(valid.slice(start, start + EXPO_BATCH), payloads);
  }
}

async function sendExpoBatch(rows: Array<{ user_id: number; token: string }>, payloads: Map<number, PushPayload>): Promise<void> {
  const messages = rows.map((row) => {
    const payload = payloads.get(row.user_id) as PushPayload;
    return {
      to: row.token,
      title: payload.title,
      body: payload.body,
      data: payload.data ?? {},
      sound: 'default',
      priority: 'high',
      // Must match the channel created in the app (apps/mobile/src/push.ts).
      channelId: 'default',
      ...(payload.badge !== undefined ? { badge: payload.badge } : {}),
    };
  });
  const res = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    console.warn('[push] expo responded', res.status, text.slice(0, 200));
    return;
  }
  let tickets: ExpoTicket[] = [];
  try {
    const parsed = JSON.parse(text) as { data?: ExpoTicket[] | ExpoTicket };
    tickets = Array.isArray(parsed.data) ? parsed.data : parsed.data ? [parsed.data] : [];
  } catch {
    return;
  }
  const dead: string[] = [];
  tickets.forEach((ticket, index) => {
    if (ticket?.status !== 'error') return;
    const code = ticket.details?.error ?? 'unknown';
    console.warn(`[push] ticket error ${code}:`, ticket.message ?? '');
    if (code === 'DeviceNotRegistered') dead.push(rows[index].token);
  });
  if (dead.length > 0) await exec('DELETE FROM push_tokens WHERE token = ANY($1::text[])', [dead]);
}

// --- Browsers and home-screen web app (Web Push) --------------------------------

type VapidKeys = { publicKey: string; privateKey: string };
export type WebSubscription = { id: number; user_id: number; endpoint: string; p256dh: string; auth: string };

let vapid: VapidKeys | null = null;

/** Generated on first use and kept in the database: replacing them would silence every subscription. */
export async function vapidKeys(): Promise<VapidKeys> {
  if (vapid) return vapid;
  await exec("INSERT INTO app_settings (key, value) VALUES ('vapid_keys', $1) ON CONFLICT (key) DO NOTHING", [
    JSON.stringify(webpush.generateVAPIDKeys()),
  ]);
  const row = await one<{ value: VapidKeys }>("SELECT value FROM app_settings WHERE key = 'vapid_keys'");
  vapid = (row as { value: VapidKeys }).value;
  return vapid;
}

/** Push services want to know who is sending; Apple refuses made-up addresses. */
export async function rememberPublicOrigin(origin: string): Promise<void> {
  await exec(
    `INSERT INTO app_settings (key, value) VALUES ('public_origin', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      WHERE app_settings.value IS DISTINCT FROM EXCLUDED.value`,
    [JSON.stringify(origin)],
  );
}

async function vapidSubject(): Promise<string> {
  const row = await one<{ value: string }>("SELECT value FROM app_settings WHERE key = 'public_origin'");
  if (row) return row.value;
  return `mailto:${/[^\s<>]+@[^\s<>]+/.exec(config.smtpFrom)?.[0] ?? 'no-reply@pigeon.local'}`;
}

/** Subscriptions name a URL this server will call, so only public https hosts are accepted. */
export function validPushEndpoint(raw: string): boolean {
  try {
    const url = new URL(raw);
    assertPublicHost(url);
    return url.protocol === 'https:' && url.port === '' && url.hostname.includes('.')
      && !/\.(local|internal|localhost|lan|home|arpa)$/i.test(url.hostname);
  } catch {
    return false;
  }
}

const webAgent = new https.Agent({ lookup: publicLookup, keepAlive: true, maxSockets: WEB_PUSH_PARALLEL });

type WebSender = (subscription: WebSubscription, body: string) => Promise<void>;

let sendToBrowser: WebSender = async (subscription, body) => {
  const { publicKey, privateKey } = await vapidKeys();
  await webpush.sendNotification(
    { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
    body,
    {
      vapidDetails: { subject: await vapidSubject(), publicKey, privateKey },
      TTL: 86400,
      urgency: 'high',
      timeout: TIMEOUT_MS,
      agent: webAgent,
    },
  );
};

/** Tests replace the network call. */
export function setWebSender(sender: WebSender): void {
  sendToBrowser = sender;
}

async function sendWeb(userIds: number[], payloads: Map<number, PushPayload>, chatId: number | null): Promise<void> {
  const rows = await query<WebSubscription>(
    `SELECT wp.id, wp.user_id, wp.endpoint, wp.p256dh, wp.auth
       FROM web_push_subscriptions wp
       JOIN refresh_tokens rt ON rt.id = wp.session_id AND rt.expires_at > NOW()
      WHERE wp.user_id = ANY($1::int[])`,
    [userIds],
  );
  const dead: number[] = [];
  const queue = [...rows];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const { title, body, data } = payloads.get(row.user_id) as PushPayload;
      const id = chatId ?? (typeof data?.chatId === 'number' ? data.chatId : 0);
      const payload: WebPushPayload = { title, body, tag: data?.admin ? 'admin' : `chat-${id}`, data: { ...data, chatId: id } };
      try {
        await sendToBrowser(row, JSON.stringify(payload));
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404/410: the browser dropped the subscription. Everything else may be temporary.
        if (status === 404 || status === 410) dead.push(row.id);
        else console.warn('[push] web push failed:', status ?? (err as Error).message);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(WEB_PUSH_PARALLEL, rows.length) }, worker));
  if (dead.length > 0) await exec('DELETE FROM web_push_subscriptions WHERE id = ANY($1::bigint[])', [dead]);
}
