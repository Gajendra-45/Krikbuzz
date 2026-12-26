import dotenv from 'dotenv';

dotenv.config();

const parseIntEnv = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  port: parseIntEnv(process.env.PORT, 5000),
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),

  databaseUrl: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/krikbuzz_live',
  dbSsl: process.env.DB_SSL === 'true',
  dbPoolMax: parseIntEnv(process.env.DB_POOL_MAX, 20),

  jwtSecret: process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-krikbuzz-live-secret-change-in-production-32chars'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  adminName: process.env.ADMIN_NAME || 'Krikbuzz Admin',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'Admin@12345'),

  simulatorAutoStart: process.env.SIMULATOR_AUTO_START !== 'false',
  simulatorIntervalMs: parseIntEnv(process.env.SIMULATOR_INTERVAL_MS, 2500),
  demoMatchId: process.env.DEMO_MATCH_ID || 'demo',
  demoTotalOvers: parseIntEnv(process.env.DEMO_TOTAL_OVERS, 20),

  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite',
  geminiTimeoutMs: parseIntEnv(process.env.GEMINI_TIMEOUT_MS, 8000),

  // CricketData.org (CricAPI) — backend-only, NEVER exposed to frontend
  cricketApiKey: process.env.CRICKET_API_KEY || '',
  cricketApiBaseUrl: (process.env.CRICKET_API_BASE_URL || 'https://api.cricapi.com/v1').replace(/\/$/, ''),
  cricketCacheTtlMs: parseIntEnv(process.env.CRICKET_CACHE_TTL_MS, 60000),
  cricketSyncIntervalMs: Math.max(15000, parseIntEnv(process.env.CRICKET_SYNC_INTERVAL_MS, 60000)),
  cricketApiTimeoutMs: parseIntEnv(process.env.CRICKET_API_TIMEOUT_MS, 10000),

  redisUrl: process.env.REDIS_URL || '',

  chatRateLimitMax: parseIntEnv(process.env.CHAT_RATE_LIMIT_MAX, 5),
  chatRateLimitWindowMs: parseIntEnv(process.env.CHAT_RATE_LIMIT_WINDOW_MS, 10000),
  apiRateLimitMax: parseIntEnv(process.env.API_RATE_LIMIT_MAX, 300),
  apiRateLimitWindowMs: parseIntEnv(process.env.API_RATE_LIMIT_WINDOW_MS, 60000),
};

export function assertProductionEnv() {
  if (!env.isProd) return;
  const missing = [];
  if (!env.jwtSecret || env.jwtSecret.length < 32) {
    missing.push('JWT_SECRET (>= 32 chars)');
  }
  if (!process.env.DATABASE_URL) {
    missing.push('DATABASE_URL');
  }
  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }
}
