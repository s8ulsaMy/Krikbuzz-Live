import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createManagedRedisClient } from '../../src/config/redis.js';
import { getChatRateLimitKey } from '../../src/rate-limit/chat-rate-limit.js';
import { createServer } from '../../src/server.js';
import { signAccessToken } from '../../src/utils/jwt.js';
import { bootstrapAdmin } from '../../../scripts/create-admin.mjs';

describe('Phase 7 Integration: Chat API, Validation, Persistence & Rate Limit Ordering', () => {
  let prisma;
  let serverInstance;
  let baseUrl;
  let redisCleanup;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const match1 = `chat_m1_${suffix}`;
  const match2 = `chat_m2_${suffix}`;
  const fanEmail = `chat-fan-${suffix}@example.com`;
  const adminEmail = `chat-admin-${suffix}@example.com`;
  let fanToken;
  let fanId;
  let adminToken;
  let moderationCalls = 0;
  let moderationMode = 'ALLOW'; // ALLOW | REJECT | FAIL

  before(async () => {
    prisma = await connectDatabase();
    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
      CHAT_RATE_LIMIT_MAX: '5',
      CHAT_RATE_LIMIT_WINDOW_MS: '10000',
    });

    redisCleanup = createManagedRedisClient({ url: config.REDIS_URL, name: 'chat-test-cleanup' });
    await redisCleanup.connect();

    const injectedProvider = {
      generateStructuredJson: async () => {
        moderationCalls += 1;
        if (moderationMode === 'FAIL') {
          throw new Error('Provider unavailable');
        }
        if (moderationMode === 'REJECT') {
          return { allowed: false, category: 'harassment', confidence: 0.99 };
        }
        return { allowed: true, category: 'none', confidence: 0.98 };
      },
    };

    serverInstance = createServer(config, { aiProvider: injectedProvider });
    const { port } = await serverInstance.start();
    baseUrl = `http://127.0.0.1:${port}`;

    const india = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
    const australia = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });
    for (const id of [match1, match2]) {
      await prisma.match.create({
        data: {
          id,
          title: `Chat Test ${id}`,
          homeTeamId: india.id,
          awayTeamId: australia.id,
          status: 'LIVE',
        },
      });
    }

    const fanRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'Password123!', name: 'Chat Fan' }),
    });
    const fanBody = await fanRes.json();
    fanToken = fanBody.token;
    fanId = fanBody.user.id;

    const adminRes = await bootstrapAdmin({
      email: adminEmail,
      password: 'AdminPassword123!',
      name: 'Chat Admin',
    });
    adminToken = signAccessToken(adminRes.user.id);
  });

  after(async () => {
    if (fanId) await redisCleanup.del(getChatRateLimitKey(fanId));
    await redisCleanup.quit();
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: [match1, match2] } } });
    await prisma.chatMessage.deleteMany({ where: { matchId: { in: [match1, match2] } } });
    await prisma.match.deleteMany({ where: { id: { in: [match1, match2] } } });
    await prisma.user.deleteMany({ where: { email: { in: [fanEmail, adminEmail] } } });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('validates auth, text rules, userId spoofing, and missing match', async () => {
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${match1}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'Hello' }),
        })
      ).status,
      401
    );

    const invalidPayloads = [
      {},
      { text: '' },
      { text: '   ' },
      { text: 'a'.repeat(501) },
      { text: 'Hi', userId: 'spoofed-id' },
      { text: 'Hi', extra: true },
    ];
    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/matches/${match1}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400);
    }

    const missRes = await fetch(`${baseUrl}/api/matches/missing-chat-match/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'Hello' }),
    });
    assert.equal(missRes.status, 404);
  });

  it('persists approved messages with OutboxEvent, rejects 422/503 without persisting, and enforces 5/10s global rate limit before AI', async () => {
    moderationCalls = 0;
    moderationMode = 'ALLOW';

    // 1. Approved message -> 201
    const ok1 = await fetch(`${baseUrl}/api/matches/${match1}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: '  Great shot!  ' }),
    });
    assert.equal(ok1.status, 201);
    const body1 = await ok1.json();
    assert.equal(body1.message.text, 'Great shot!');
    assert.equal(body1.message.userId, fanId);
    assert.equal(body1.message.userName, 'Chat Fan');
    assert.equal(body1.message.seq, 1);

    // 2. Rejected by AI -> 422, no ChatMessage or OutboxEvent created
    moderationMode = 'REJECT';
    const rej = await fetch(`${baseUrl}/api/matches/${match1}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'abusive text' }),
    });
    assert.equal(rej.status, 422);
    const rejBody = await rej.json();
    assert.equal(rejBody.error.code, 'CONTENT_REJECTED');

    // 3. AI unavailable -> 503, no ChatMessage or OutboxEvent created
    moderationMode = 'FAIL';
    const unavail = await fetch(`${baseUrl}/api/matches/${match1}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'normal text' }),
    });
    assert.equal(unavail.status, 503);

    // 4 & 5. Two more allowed messages (even across match2) -> total 5 attempts used
    moderationMode = 'ALLOW';
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${match2}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
          body: JSON.stringify({ text: 'Cross-match msg 4' }),
        })
      ).status,
      201
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${match1}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
          body: JSON.stringify({ text: 'Msg 5' }),
        })
      ).status,
      201
    );

    const callsAtLimit = moderationCalls;
    assert.equal(callsAtLimit, 5);

    // 6th attempt -> 429 with Retry-After, and moderation was NOT called!
    const rateLimited = await fetch(`${baseUrl}/api/matches/${match2}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'Should be rate limited' }),
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(Number.parseInt(rateLimited.headers.get('Retry-After'), 10) >= 1);
    assert.equal(moderationCalls, callsAtLimit);

    // ADMIN can post and goes through same moderation
    const adminOk = await fetch(`${baseUrl}/api/matches/${match1}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ text: 'Admin cheering!' }),
    });
    assert.equal(adminOk.status, 201);

    // Verify match1 has exactly 3 persisted messages and 3 OutboxEvents
    assert.equal(await prisma.chatMessage.count({ where: { matchId: match1 } }), 3);
    assert.equal(
      await prisma.outboxEvent.count({
        where: { aggregateId: match1, aggregateType: 'MATCH_CHAT', eventType: 'chat.created' },
      }),
      3
    );

    // GET history with cursor pagination
    const page1Res = await fetch(`${baseUrl}/api/matches/${match1}/chat?limit=2`);
    assert.equal(page1Res.status, 200);
    const page1 = await page1Res.json();
    assert.deepEqual(
      page1.messages.map((m) => m.seq),
      [2, 3]
    );
    assert.equal(page1.nextCursor, 2);
    assert.equal('passwordHash' in page1.messages[0], false);

    const page2Res = await fetch(`${baseUrl}/api/matches/${match1}/chat?limit=2&cursor=${page1.nextCursor}`);
    assert.equal(page2Res.status, 200);
    const page2 = await page2Res.json();
    assert.deepEqual(
      page2.messages.map((m) => m.seq),
      [1]
    );
    assert.equal(page2.nextCursor, null);
  });
});
