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
};
