import assert from 'node:assert/strict';
import WebSocket from '../node_modules/ws/index.js';
import { parseEnv } from '../server/src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../server/src/config/prisma.js';
import { createManagedRedisClient } from '../server/src/config/redis.js';
import { getChatRateLimitKey } from '../server/src/rate-limit/chat-rate-limit.js';
import { createServer } from '../server/src/server.js';
import { startOutboxWorker } from '../server/src/workers/outbox.worker.js';

async function main() {
  const prisma = await connectDatabase();
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `smoke_p7_${suffix}`;
  const fanEmail = `smoke-p7-${suffix}@example.com`;
  let serverA = null;
  let serverB = null;
  let outbox = null;
  let redisCleanup = null;
  let fanId = null;

  try {
    const cfg = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });

    redisCleanup = createManagedRedisClient({ url: cfg.REDIS_URL, name: 'p7-smoke-cleanup' });
    await redisCleanup.connect();

    const india = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
    const australia = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });
    await prisma.match.create({
      data: { id: matchId, title: `Phase 7 Smoke ${suffix}`, homeTeamId: india.id, awayTeamId: australia.id, status: 'LIVE' },
    });

    const mockProvider = {
      generateStructuredJson: async ({ input }) => {
        if (input.includes('TOXIC_TEST_FIXTURE')) {
          return { allowed: false, category: 'harassment', confidence: 0.99 };
        }
        return { allowed: true, category: 'none', confidence: 0.98 };
      },
    };

    serverA = createServer(cfg, { aiProvider: mockProvider });
    serverB = createServer(cfg, { aiProvider: mockProvider });
    const [a, b] = await Promise.all([serverA.start(), serverB.start()]);

    outbox = await startOutboxWorker({
      lockKey: 79800000 + Math.floor(Math.random() * 100000),
      pollIntervalMs: 30,
      disconnectOnStop: false,
    });

    const signup = await fetch(`http://127.0.0.1:${a.port}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'Password123!', name: 'Smoke P7 Fan' }),
    });
    const signupBody = await signup.json();
    const token = signupBody.token;
    fanId = signupBody.user.id;

    const wsB = new WebSocket(`ws://127.0.0.1:${b.port}/ws?matchId=${matchId}&since=0`);
    await new Promise((r) => wsB.once('open', r));
    const received = [];
    wsB.on('message', (d) => received.push(JSON.parse(d.toString())));

    const okRes = await fetch(`http://127.0.0.1:${a.port}/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: 'Great six!' }),
    });
    assert.equal(okRes.status, 201);

    const rejRes = await fetch(`http://127.0.0.1:${a.port}/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: 'TOXIC_TEST_FIXTURE' }),
    });
    assert.equal(rejRes.status, 422);

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (received.length === 1) return resolve();
        if (Date.now() > deadline) return reject(new Error('Phase 7 smoke WS timed out'));
        setTimeout(check, 25);
      };
      check();
    });

    assert.equal(received[0].type, 'chat');
    assert.equal(received[0].message.text, 'Great six!');
    console.log('[PASS] Phase 7 chat persistence, moderation, and cross-instance WebSocket delivery verified');

    await new Promise((r) => {
      wsB.once('close', r);
      wsB.close();
    });
  } finally {
    if (outbox) await outbox.stop('smoke-complete');
    if (fanId && redisCleanup) await redisCleanup.del(getChatRateLimitKey(fanId));
    if (redisCleanup) await redisCleanup.quit();
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.chatMessage.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { email: fanEmail } });
    if (serverA) await serverA.shutdown('smoke-complete');
    if (serverB) await serverB.shutdown('smoke-complete');
    await disconnectDatabase();
  }
}

await main();
