import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRedisHealth, createManagedRedisClient } from '../config/redis.js';
import { ServiceUnavailableError, TooManyRequestsError } from '../utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LUA_SCRIPT = fs.readFileSync(path.join(__dirname, 'chat-rate-limit.lua'), 'utf8');

export function getChatRateLimitKey(userId) {
  return `krikbuzz:chat:rate:${userId}`;
}

export function createChatRateLimiter({
  redisClient = null,
  redisUrl,
  maxRequests = 5,
  windowMs = 10000,
  enabled = true,
  logger,
} = {}) {
  let client = redisClient;
  let ownsClient = false;

  if (!client && enabled && redisUrl) {
    client = createManagedRedisClient({ url: redisUrl, name: 'chat-rate-limit', logger });
    ownsClient = true;
  }

  const connect = async () => {
    if (ownsClient && client && !client.isOpen) {
      await client.connect();
    }
  };

  const checkAndConsume = async (userId) => {
    if (!enabled || !client || !client.isReady) {
      throw new ServiceUnavailableError('Chat rate limiter is unavailable');
    }

    const key = getChatRateLimitKey(userId);
    const member = `${Date.now()}:${crypto.randomUUID()}`;

    let result;
    try {
      result = await client.eval(LUA_SCRIPT, {
        keys: [key],
        arguments: [String(windowMs), String(maxRequests), member],
      });
    } catch (err) {
      logger?.warn('Redis rate-limit evaluation failed', { message: err.message });
      throw new ServiceUnavailableError('Chat rate limiter is unavailable');
    }

    const allowed = Number(result?.[0]) === 1;
    const remaining = Number(result?.[1] ?? 0);
    const retryAfterMs = Number(result?.[2] ?? windowMs);

    if (!allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
      throw new TooManyRequestsError(
        `Rate limit exceeded. Try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds
      );
    }

    return {
      allowed: true,
      remaining,
      retryAfterMs: 0,
    };
  };

  const close = async () => {
    if (ownsClient && client && client.isOpen) {
      await client.quit();
    }
  };

  return {
    connect,
    checkAndConsume,
    checkHealth: () => checkRedisHealth(client),
    close,
  };
}
