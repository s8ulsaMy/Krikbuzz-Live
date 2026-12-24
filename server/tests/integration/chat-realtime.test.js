import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createManagedRedisClient } from '../../src/config/redis.js';
import { getChatRateLimitKey } from '../../src/rate-limit/chat-rate-limit.js';
import { createServer } from '../../src/server.js';
import { startOutboxWorker } from '../../src/workers/outbox.worker.js';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('Phase 7 Integration: Multi-Instance Realtime Fan Chat', () => {
  let prisma;
  let instanceA;
  let instanceB;
  let outboxWorker;
  let redisCleanup;
  let baseUrlA;
  let wsUrlA;
  let wsUrlB;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchA = `chat_rt_a_${suffix}`;
  const matchB = `chat_rt_b_${suffix}`;
  const fanEmail = `chat-rt-fan-${suffix}@example.com`;
  let fanToken;
  let fanId;

  before(async () => {
    prisma = await connectDatabase();
    const cfgA = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    const cfgB = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });

    redisCleanup = createManagedRedisClient({ url: cfgA.REDIS_URL, name: 'chat-rt-cleanup' });
    await redisCleanup.connect();

    const allowProvider = {
      generateStructuredJson: async () => ({ allowed: true, category: 'none', confidence: 0.99 }),
    };

    instanceA = createServer(cfgA, { aiProvider: allowProvider });
    instanceB = createServer(cfgB, { aiProvider: allowProvider });
    const [addrA, addrB] = await Promise.all([instanceA.start(), instanceB.start()]);
    baseUrlA = `http://127.0.0.1:${addrA.port}`;
    wsUrlA = `ws://127.0.0.1:${addrA.port}`;
    wsUrlB = `ws://127.0.0.1:${addrB.port}`;

    outboxWorker = await startOutboxWorker({
      lockKey: 79500000 + Math.floor(Math.random() * 100000),
      pollIntervalMs: 30,
      disconnectOnStop: false,
    });

    const india = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
    const australia = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });
    for (const id of [matchA, matchB]) {
      await prisma.match.create({
        data: { id, title: `RT Chat ${id}`, homeTeamId: india.id, awayTeamId: australia.id, status: 'LIVE' },
      });
    }

    const fanRes = await fetch(`${baseUrlA}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'Password123!', name: 'RT Fan' }),
    });
    const fanBody = await fanRes.json();
    fanToken = fanBody.token;
    fanId = fanBody.user.id;
  });

  after(async () => {
    if (outboxWorker) await outboxWorker.stop('test');
    if (fanId) await redisCleanup.del(getChatRateLimitKey(fanId));
    await redisCleanup.quit();
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: [matchA, matchB] } } });
    await prisma.chatMessage.deleteMany({ where: { matchId: { in: [matchA, matchB] } } });
    await prisma.match.deleteMany({ where: { id: { in: [matchA, matchB] } } });
    await prisma.user.deleteMany({ where: { email: fanEmail } });
    await instanceA.shutdown('test');
    await instanceB.shutdown('test');
    await disconnectDatabase();
  });

  it('delivers approved chat across two instances with match isolation and deduplication', async () => {
    const wsA = await connectWs(`${wsUrlA}/ws?matchId=${matchA}&since=0`);
    const wsB = await connectWs(`${wsUrlB}/ws?matchId=${matchA}&since=0`);
    const wsOther = await connectWs(`${wsUrlB}/ws?matchId=${matchB}&since=0`);

    const msgsA = [];
    const msgsB = [];
    const msgsOther = [];
    wsA.on('message', (d) => msgsA.push(JSON.parse(d.toString())));
    wsB.on('message', (d) => msgsB.push(JSON.parse(d.toString())));
    wsOther.on('message', (d) => msgsOther.push(JSON.parse(d.toString())));

    const postRes = await fetch(`${baseUrlA}/api/matches/${matchA}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'Multi-instance chat works!' }),
    });
    assert.equal(postRes.status, 201);

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (msgsA.length >= 1 && msgsB.length >= 1) return resolve();
        if (Date.now() > deadline) return reject(new Error('Chat fanout timed out'));
        setTimeout(check, 25);
      };
      check();
    });

    assert.equal(msgsA[0].type, 'chat');
    assert.equal(msgsA[0].matchId, matchA);
    assert.equal(msgsA[0].seq, 1);
    assert.equal(msgsA[0].message.text, 'Multi-instance chat works!');
    assert.equal(msgsB[0].message.id, msgsA[0].message.id);
    assert.equal(msgsOther.length, 0);

    // Duplicate notification should not deliver a second copy
    instanceA.wsManager.eventBus.dispatchNotification(matchA, {
      type: 'chat.created',
      matchId: matchA,
      seq: 1,
      eventKey: `chat:${matchA}:1`,
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(msgsA.length, 1);

    // Ball sequence unaffected
    const m = await prisma.match.findUniqueOrThrow({ where: { id: matchA } });
    assert.equal(m.lastBallSeq, 0);

    await Promise.all(
      [wsA, wsB, wsOther].map(
        (ws) =>
          new Promise((r) => {
            ws.once('close', r);
            ws.close();
          })
      )
    );
  });
});
