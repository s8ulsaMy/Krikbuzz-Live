import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');
const requestedEnvFile = process.env.ENV_FILE?.trim();
const rootEnvPath = requestedEnvFile
  ? path.resolve(repoRoot, requestedEnvFile)
  : path.join(repoRoot, '.env');

dotenv.config({ path: rootEnvPath });

export const WEAK_JWT_SECRETS = new Set([
  'replace-with-secure-random-secret',
  'replace-with-secure-random-secret-at-least-32-chars',
  'local-dev-jwt-secret-change-in-production',
  'changeme',
  'secret',
  'jwt-secret',
]);

export function validateJwtSecretValue(secret) {
  if (!secret || typeof secret !== 'string') {
    return 'JWT_SECRET is required';
  }
  if (secret.length < 32) {
    return 'JWT_SECRET must be at least 32 characters long';
  }
  if (WEAK_JWT_SECRETS.has(secret)) {
    return 'JWT_SECRET must not use an insecure placeholder value';
  }
  return null;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  CORS_ORIGIN: z.string().trim().default('http://localhost:5173,http://127.0.0.1:5173'),
  SERVE_CLIENT_DIST: z
    .string()
    .optional()
    .transform((val) => (val === undefined ? undefined : val.toLowerCase() === 'true')),
  ALLOW_SAME_ORIGIN_CORS: z
    .string()
    .optional()
    .transform((val) => (val === undefined ? undefined : val.toLowerCase() === 'true')),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  JSON_BODY_LIMIT: z.string().trim().min(1).default('100kb'),
  WS_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).default(30000),
  DATABASE_URL: z.string().trim().optional(),
  DIRECT_URL: z.string().trim().optional(),
  WORKER_DATABASE_URL: z.string().trim().optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().trim().min(1).default('1h'),
  JWT_ISSUER: z.string().trim().min(1).default('krikbuzz-live'),
  JWT_AUDIENCE: z.string().trim().min(1).default('krikbuzz-live-api'),
  ADMIN_EMAIL: z.string().trim().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_NAME: z.string().trim().optional(),
  SIMULATOR_ENABLED: z
    .string()
    .optional()
    .default('true')
    .transform((val) => val.toLowerCase() !== 'false'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(2000),
  SIMULATOR_MATCH_ID: z.string().trim().min(1).default('demo'),
  REDIS_URL: z.string().trim().default('redis://127.0.0.1:6379'),
  REDIS_ENABLED: z
    .string()
    .optional()
    .default('true')
    .transform((val) => val.toLowerCase() !== 'false'),
  OUTBOX_ENABLED: z
    .string()
    .optional()
    .default('true')
    .transform((val) => val.toLowerCase() !== 'false'),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(20).max(10000).default(100),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(10),
  OUTBOX_LOCK_KEY: z.coerce.number().int().default(73849202),
  WS_MAX_BUFFERED_BYTES: z.coerce.number().int().min(1024).default(1048576),
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-helium'),
  AI_PROVIDER: z.enum(['gemini', 'ollama']).default('gemini'),
  OLLAMA_BASE_URL: z.string().trim().url().default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().trim().min(1).default('qwen2.5:3b-instruct-q4_K_M'),
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(15000),
  OLLAMA_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(1),
  OLLAMA_NUM_CTX: z.coerce.number().int().min(256).max(8192).default(1024),
  OLLAMA_KEEP_ALIVE: z.string().trim().min(1).default('30m'),
  AI_MODERATION_ENABLED: z
    .string()
    .optional()
    .default('true')
    .transform((val) => val.toLowerCase() !== 'false'),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(5000),
  AI_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(10),
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100).default(5),
  CHAT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(100).max(600000).default(10000),
  AI_COMMENTARY_ENABLED: z
    .string()
    .optional()
    .default('true')
    .transform((val) => val.toLowerCase() !== 'false'),
  AI_COMMENTARY_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
  AI_COMMENTARY_POLL_MS: z.coerce.number().int().min(50).max(60000).default(500),
  AI_COMMENTARY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(8),
  AI_COMMENTARY_RETRY_BASE_MS: z.coerce.number().int().min(50).max(60000).default(2000),
  AI_COMMENTARY_MAX_DELAY_MS: z.coerce.number().int().min(100).max(300000).default(60000),
  AI_COMMENTARY_MAX_RPM: z.coerce.number().int().min(1).max(600).default(30),
  ASK_MATCH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(500).default(20),
  ASK_MATCH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(100).max(600000).default(60000),
});

export function parseEnv(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;

  if (data.NODE_ENV === 'production') {
    if (!data.REDIS_ENABLED) {
      throw new Error('Invalid environment configuration: REDIS_ENABLED must be true in production');
    }
    if (!data.REDIS_URL) {
      throw new Error('Invalid environment configuration: REDIS_URL is required in production');
    }
  }

  if (data.NODE_ENV === 'production' || data.JWT_SECRET !== undefined) {
    const jwtError = validateJwtSecretValue(data.JWT_SECRET);
    if (jwtError && (data.NODE_ENV === 'production' || data.JWT_SECRET !== '')) {
      throw new Error(`Invalid environment configuration: ${jwtError}`);
    }
  }

  const corsOrigins = data.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    ...data,
    corsOrigins,
    serveClientDist: data.SERVE_CLIENT_DIST ?? data.NODE_ENV === 'production',
    allowSameOriginCors: data.ALLOW_SAME_ORIGIN_CORS ?? data.NODE_ENV === 'production',
  };
}

export const env = parseEnv();
