import 'dotenv/config';

export function readConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT không hợp lệ');
  if (!env.MONGODB_URI) throw new Error('Thiếu MONGODB_URI');
  const origins = (env.FRONTEND_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  if (env.NODE_ENV === 'production' && origins.length === 0) throw new Error('Thiếu FRONTEND_ORIGINS');
  for (const origin of origins) {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) throw new Error('FRONTEND_ORIGINS phải chứa các origin HTTP(S)');
    if (env.NODE_ENV === 'production' && url.protocol !== 'https:') throw new Error('Production yêu cầu origin HTTPS');
  }
  return { port, mongoUri: env.MONGODB_URI, database: env.MONGODB_DB || 'loadpool', origins, production: env.NODE_ENV === 'production' };
}
