import crypto from 'node:crypto';

function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

const isProd = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET ?? '';
if (jwtSecret === '') {
  if (isProd) {
    throw new Error('JWT_SECRET is required in production');
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[pigeon] JWT_SECRET not set: using an ephemeral dev secret (tokens reset on restart)');
}

export const config = {
  isProd,
  port: Number(env('PORT', '4000')),
  host: env('HOST', '0.0.0.0'),
  databaseUrl: env('DATABASE_URL', 'postgres://pigeon:pigeon@127.0.0.1:5433/pigeon'),
  jwtSecret,
  accessTokenTtlSeconds: Number(env('ACCESS_TOKEN_TTL', '900')),
  refreshTokenTtlDays: Number(env('REFRESH_TOKEN_TTL_DAYS', '30')),
  // Extra web origins allowed by CORS besides localhost/Expo dev clients.
  corsOrigins: env('CORS_ORIGINS', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // SMTP for recovery emails. When unset, codes are logged to the server console (dev).
  smtpHost: env('SMTP_HOST', ''),
  smtpPort: Number(env('SMTP_PORT', '587')),
  smtpSecure: env('SMTP_SECURE', 'false') === 'true',
  smtpUser: env('SMTP_USER', ''),
  smtpPass: env('SMTP_PASS', ''),
  smtpFrom: env('SMTP_FROM', 'Pigeon <no-reply@pigeon.local>'),
  // Media: files on disk under uploadDir, metadata in Postgres.
  uploadDir: env('UPLOAD_DIR', './uploads'),
  voiceMaxBytes: Number(env('VOICE_MAX_BYTES', String(5 * 1024 * 1024))),
  // Total uploads one account may keep on the server.
  mediaQuotaBytes: Number(env('MEDIA_QUOTA_BYTES', String(2 * 1024 ** 3))),
  // Uploads are refused when less than this is free: Postgres shares the same disk.
  mediaMinFreeBytes: Number(env('MEDIA_MIN_FREE_BYTES', String(2 * 1024 ** 3))),
};
