import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../src/config/env.js';
import { createChatRateLimiter, getChatRateLimitKey } from '../../src/rate-limit/chat-rate-limit.js';
import { createManagedRedisClient } from '../../src/config/redis.js';
import { TooManyRequestsError } from '../../src/utils/errors.js';

describe('Phase 7 Integration: Redis Lua Sliding-Window Rate Limiter', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const userA = `rl_user_a_${suffix}`;
  const userB = `rl_user_b_${suffix}`;
  let cleanupClient;

  before(async () => {
    cleanupClient = createManagedRedisClient({ url: env.REDIS_URL, name: 'rl-test-cleanup' });
    await cleanupClient.connect();
  });

  after(async () => {
    await cleanupClient.del(getChatRateLimitKey(userA), getChatRateLimitKey(userB));
    await cleanupClient.quit();
  });

  it('allows 5 requests, rejects 6th with 429 + Retry-After, shares limit across instances, and restores after window', async () => {
    const limiter1 = createChatRateLimiter({
      redisUrl: env.REDIS_URL,
      maxRequests: 5,
      windowMs: 350,
      enabled: true,
    });
    const limiter2 = createChatRateLimiter({
      redisUrl: env.REDIS_URL,
      maxRequests: 5,
      windowMs: 350,
      enabled: true,
    });
    await Promise.all([limiter1.connect(), limiter2.connect()]);

    try {
      // 3 on instance 1, 2 on instance 2 -> 5 total allowed
      for (let i = 0; i < 3; i += 1) {
        assert.equal((await limiter1.checkAndConsume(userA)).allowed, true);
      }
      for (let i = 0; i < 2; i += 1) {
        assert.equal((await limiter2.checkAndConsume(userA)).allowed, true);
      }

      // 6th rejected with 429 and Retry-After
      await assert.rejects(
        () => limiter1.checkAndConsume(userA),
        (err) => err instanceof TooManyRequestsError && err.statusCode === 429 && err.retryAfterSeconds >= 1
      );

      // Wait for window to expire -> capacity restored
      await new Promise((r) => setTimeout(r, 400));
      assert.equal((await limiter1.checkAndConsume(userA)).allowed, true);
    } finally {
      await Promise.all([limiter1.close(), limiter2.close()]);
    }
  });

  it('enforces max 5 out of 10 concurrent requests atomically', async () => {
    const limiter = createChatRateLimiter({
      redisUrl: env.REDIS_URL,
      maxRequests: 5,
      windowMs: 5000,
      enabled: true,
    });
    await limiter.connect();

    try {
      const results = await Promise.allSettled(
        Array.from({ length: 10 }, () => limiter.checkAndConsume(userB))
      );
      const allowedCount = results.filter((r) => r.status === 'fulfilled').length;
      const rejectedCount = results.filter(
        (r) => r.status === 'rejected' && r.reason instanceof TooManyRequestsError
      ).length;

      assert.equal(allowedCount, 5);
      assert.equal(rejectedCount, 5);
    } finally {
      await limiter.close();
    }
  });
});
