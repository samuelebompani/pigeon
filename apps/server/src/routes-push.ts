import type { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from './auth';
import { exec } from './db';
import { badRequest, unauthorized } from './errors';
import { jsonBody, parseBody } from './http';
import { rememberPublicOrigin, validPushEndpoint, vapidKeys } from './push';

const subscriptionSchema = z.object({
  endpoint: z.string().max(2000),
  keys: z.object({
    // An uncompressed P-256 point and a 16-byte secret, both base64url.
    p256dh: z.string().regex(/^[\w-]{86,88}=*$/),
    auth: z.string().regex(/^[\w-]{22,24}=*$/),
  }),
});
const MAX_BROWSERS_PER_USER = 20;

export function registerPushRoutes(api: Hono<AppEnv>): void {
  api.post('/api/push/token', async (c) => {
    const body = parseBody(
      z.object({ token: z.string().trim().min(8).max(255), platform: z.string().max(16).optional() }),
      await jsonBody(c),
    );
    await exec(
      `INSERT INTO push_tokens (user_id, token, platform, session_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (token) DO UPDATE
         SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform,
             session_id = EXCLUDED.session_id, updated_at = NOW()`,
      [c.get('user').id, body.token, body.platform ?? 'unknown', c.get('sessionId')],
    );
    return c.json({ ok: true });
  });

  api.delete('/api/push/token', async (c) => {
    const body = parseBody(z.object({ token: z.string() }), await jsonBody(c));
    await exec('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [body.token, c.get('user').id]);
    return c.json({ ok: true });
  });

  api.get('/api/push/web/key', async (c) => c.json({ publicKey: (await vapidKeys()).publicKey }));

  api.post('/api/push/web/subscription', async (c) => {
    const user = c.get('user');
    const sessionId = c.get('sessionId');
    // Tied to the session, so logging out silences this browser.
    if (sessionId === null) throw unauthorized('auth.session_expired');
    const body = parseBody(subscriptionSchema, await jsonBody(c));
    if (!validPushEndpoint(body.endpoint)) throw badRequest('push.endpoint_invalid');
    await exec(
      `INSERT INTO web_push_subscriptions (user_id, session_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [user.id, sessionId, body.endpoint, body.keys.p256dh, body.keys.auth],
    );
    await exec(
      `DELETE FROM web_push_subscriptions WHERE user_id = $1 AND id NOT IN
         (SELECT id FROM web_push_subscriptions WHERE user_id = $1 ORDER BY id DESC LIMIT $2)`,
      [user.id, MAX_BROWSERS_PER_USER],
    );
    // The page's own address identifies this server to the push services.
    const origin = c.req.header('origin');
    if (origin && origin === `https://${c.req.header('host')}`) await rememberPublicOrigin(origin);
    return c.json({ ok: true });
  });

  api.delete('/api/push/web/subscription', async (c) => {
    const body = parseBody(z.object({ endpoint: z.string().max(2000) }), await jsonBody(c));
    await exec('DELETE FROM web_push_subscriptions WHERE endpoint = $1 AND user_id = $2', [body.endpoint, c.get('user').id]);
    return c.json({ ok: true });
  });
}
