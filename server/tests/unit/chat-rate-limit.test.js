import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createChatRateLimiter,
  getChatRateLimitKey,
} from '../../src/rate-limit/chat-rate-limit.js';
import { ServiceUnavailableError } from '../../src/utils/errors.js';

describe('Phase 7 Unit: Chat Rate Limiter Fail-Closed', () => {
  it('uses global per-user key format', () => {
    assert.equal(getChatRateLimitKey('user_123'), 'krikbuzz:chat:rate:user_123');
  });

  it('fails closed with 503 when Redis is disabled, unready, or throws', async () => {
    const disabled = createChatRateLimiter({ enabled: false });
    await assert.rejects(
      () => disabled.checkAndConsume('u1'),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
    );

    const unready = createChatRateLimiter({
      enabled: true,
      redisClient: { isReady: false },
    });
    await assert.rejects(
      () => unready.checkAndConsume('u1'),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
    );

    const throwing = createChatRateLimiter({
      enabled: true,
      redisClient: {
        isReady: true,
        eval: async () => {
          throw new Error('Redis connection lost');
        },
      },
    });
    await assert.rejects(
      () => throwing.checkAndConsume('u1'),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
    );
  });
});
