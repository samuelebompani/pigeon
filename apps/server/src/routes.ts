import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { CLIENT_HEADER, LEGACY_LEGAL_VERSION, LEGAL_VERSION } from '@pigeon/shared';
import { buildAdminStats } from './admin-stats';
import { bearerToken, resolveAccessToken, touchLastSeen, type AppEnv } from './auth';
import { isV2Client } from './client-version';
import { config } from './config';
import { ApiError, forbidden, unauthorized } from './errors';
import { clientIp, drainUnread } from './http';
import { buildServerStatus, countRequests } from './monitor';
import { markV2Session } from './realtime';
import { registerAuthRoutes } from './routes-auth';
import { registerChatRoutes } from './routes-chats';
import { registerGroupRoutes } from './routes-groups';
import { registerMediaRoutes } from './routes-media';
import { registerMessageRoutes } from './routes-messages';
import { registerNestRoutes } from './routes-nest';
import { registerPushRoutes } from './routes-push';
import { registerSecretRoutes } from './routes-secret';

export const api = new Hono<AppEnv>();

api.use('*', countRequests);

// --- CORS ---------------------------------------------------------------------

function originAllowed(origin: string): boolean {
  if (config.corsOrigins.includes(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.protocol === 'exp:' || url.protocol === 'exps:') return true;
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return true;
    if (url.hostname.endsWith('.exp.direct') || url.hostname.endsWith('.expo.dev')) return true;
  } catch {
    return false;
  }
  return false;
}

api.use(
  '*',
  cors({
    origin: (origin) => (origin && originAllowed(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'Range', CLIENT_HEADER],
    exposeHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length', 'Content-Disposition'],
    maxAge: 86400,
  }),
);

// --- Middleware ---------------------------------------------------------------

/** Everything except uploads is small JSON: nobody gets to fill the memory with it. */
const jsonLimit = bodyLimit({
  maxSize: 256 * 1024,
  onError: (c) => {
    c.header('connection', 'close'); // a body of unknown length was cut short: see drain()
    throw new ApiError(413, 'common.too_large');
  },
});
const isUpload = (method: string, path: string) => method === 'POST' && (path === '/api/media' || path === '/api/media/voice');

api.use('*', (c, next) => (isUpload(c.req.method, c.req.path) ? next() : jsonLimit(c, next)));

const PUBLIC_PATHS = new Set([
  '/api/health',
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/recover',
  '/api/auth/recover/request',
  '/api/auth/recover/email',
]);

const SIGNED_MEDIA_PATH = /^\/api\/media\/\d+$/;

api.use('*', async (c, next) => {
  c.set('v2', isV2Client(c.req.header(CLIENT_HEADER)));
  const signedMedia = c.req.method === 'GET' && SIGNED_MEDIA_PATH.test(c.req.path);
  if (c.req.method === 'OPTIONS' || PUBLIC_PATHS.has(c.req.path) || signedMedia) {
    await next();
    return;
  }
  const token = bearerToken(c.req.header('authorization'));
  if (!token) throw unauthorized('auth.required');
  const { user, sessionId } = await resolveAccessToken(token);
  c.set('user', user);
  c.set('sessionId', sessionId);
  c.set('ip', clientIp(c.req.header('x-forwarded-for')));
  if (c.get('v2')) markV2Session(sessionId);
  // Updated Terms/Privacy must be accepted before using the service, while
  // account settings, security/data-rights endpoints stay reachable.
  const path = c.req.path;
  const termsExempt =
    path === '/api/me' ||
    path === '/api/me/terms' ||
    path === '/api/me/export' ||
    path === '/api/me/password' ||
    path === '/api/me/email' ||
    path === '/api/me/recovery-codes' ||
    path.startsWith('/api/me/sessions') ||
    path.startsWith('/api/push/');
  const termsAccepted = user.terms_version === LEGAL_VERSION || (!c.get('v2') && user.terms_version === LEGACY_LEGAL_VERSION);
  if (!termsAccepted && !termsExempt) throw forbidden('auth.terms_required');
  if (user.show_last_seen) void touchLastSeen(user.id).catch(() => undefined);
  await next();
});

api.onError(async (err, c) => {
  await drainUnread(c.req.raw);
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status as ContentfulStatusCode);
  }
  // Something it was about has just been deleted by somebody else.
  if ((err as { code?: string }).code === '23503') return c.json({ error: { code: 'common.gone', message: 'This has just been deleted.' } }, 404);
  console.error('[api] unhandled error:', err);
  return c.json({ error: { code: 'common.server', message: 'Internal server error' } }, 500);
});

api.notFound((c) => c.json({ error: { code: 'common.not_found', message: 'Not found' } }, 404));

// --- Routes -------------------------------------------------------------------

api.get('/api/health', (c) => c.json({ ok: true }));

// Aggregated, anonymised statistics; is_admin only.
api.get('/api/admin/stats', async (c) => {
  if (!c.get('user').is_admin) throw forbidden('admin.required');
  return c.json(await buildAdminStats());
});

// The state of the machine; is_admin only.
api.get('/api/admin/server', async (c) => {
  if (!c.get('user').is_admin) throw forbidden('admin.required');
  return c.json(await buildServerStatus());
});

registerAuthRoutes(api);
registerPushRoutes(api);
registerMediaRoutes(api);
registerChatRoutes(api);
registerGroupRoutes(api);
registerMessageRoutes(api);
registerNestRoutes(api);
registerSecretRoutes(api);
