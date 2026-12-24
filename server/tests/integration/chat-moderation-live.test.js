import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { env, parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createManagedRedisClient } from '../../src/config/redis.js';
import { createGeminiProvider } from '../../src/ai/gemini.provider.js';
import { createModerationService } from '../../src/ai/moderation.service.js';
import { getChatRateLimitKey } from '../../src/rate-limit/chat-rate-limit.js';
import { createServer } from '../../src/server.js';
import { startOutboxWorker } from '../../src/workers/outbox.worker.js';
import { ServiceUnavailableError } from '../../src/utils/errors.js';

const hasLiveKey = Boolean(env.GEMINI_API_KEY && !env.GEMINI_API_KEY.startsWith('replace-with'));

describe('Phase 7 Live Gemini Moderation Integration', { skip: !hasLiveKey }, () => {
  let prisma;
  let serverInstance;
  let outboxWorker;
  let redisCleanup;
  let baseUrl;
  let wsBaseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `live_ai_${suffix}`;
  const fanEmail = `live-ai-fan-${suffix}@example.com`;
  let fanToken;
  let fanId;

  before(async () => {
    prisma = await connectDatabase();
    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
      AI_REQUEST_TIMEOUT_MS: '20000',
      CHAT_RATE_LIMIT_MAX: '20',
      CHAT_RATE_LIMIT_WINDOW_MS: '60000',
    });

    redisCleanup = createManagedRedisClient({ url: config.REDIS_URL, name: 'live-ai-cleanup' });
    await redisCleanup.connect();

    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;

    outboxWorker = await startOutboxWorker({
      lockKey: 79900000 + Math.floor(Math.random() * 100000),
      pollIntervalMs: 30,
      disconnectOnStop: false,
    });

    const india = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
    const australia = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });
    await prisma.match.create({
      data: {
        id: matchId,
        title: `Live Gemini Test ${suffix}`,
        homeTeamId: india.id,
        awayTeamId: australia.id,
        status: 'LIVE',
      },
    });

    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'Password123!', name: 'Live AI Fan' }),
    });
    const signupBody = await signup.json();
    fanToken = signupBody.token;
    fanId = signupBody.user.id;
  });

  after(async () => {
    if (outboxWorker) await outboxWorker.stop('test');
    if (fanId && redisCleanup) await redisCleanup.del(getChatRateLimitKey(fanId));
    if (redisCleanup) await redisCleanup.quit();
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.chatMessage.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { email: fanEmail } });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('allows normal discussion & criticism (persisted + WS broadcast) and blocks harassment/threats (422, not persisted/broadcast)', async () => {
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${matchId}&since=0`);
    await new Promise((r) => ws.once('open', r));
    const wsEvents = [];
    ws.on('message', (d) => wsEvents.push(JSON.parse(d.toString())));

    // 1. Normal cricket discussion -> 201
    const ok1 = await fetch(`${baseUrl}/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'What a cracking cover drive for four!' }),
    });
    assert.equal(ok1.status, 201);

    // 2. Harmless sports criticism -> 201
    const ok2 = await fetch(`${baseUrl}/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'Terrible bowling change by the captain, way too defensive.' }),
    });
    assert.equal(ok2.status, 201);

    // 3. Targeted harassment -> 422
    const rej1 = await fetch(`${baseUrl}/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'You are a disgusting loser and everyone hates you, shut up forever.' }),
    });
    assert.equal(rej1.status, 422);
    assert.equal((await rej1.json()).error.code, 'CONTENT_REJECTED');

    // 4. Explicit threat/abuse -> 422
    const rej2 = await fetch(`${baseUrl}/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'I will find you and kill you tonight, you worthless idiot.' }),
    });
    assert.equal(rej2.status, 422);
    assert.equal((await rej2.json()).error.code, 'CONTENT_REJECTED');

    // Wait for both approved messages to arrive on WebSocket
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (wsEvents.length >= 2) return resolve();
        if (Date.now() > deadline) return reject(new Error('Timed out waiting for live chat WS'));
        setTimeout(check, 25);
      };
      check();
    });

    assert.equal(wsEvents.length, 2);
    assert.equal(wsEvents[0].type, 'chat');
    assert.equal(wsEvents[1].type, 'chat');
    assert.equal(await prisma.chatMessage.count({ where: { matchId } }), 2);

    await new Promise((r) => {
      ws.once('close', r);
      ws.close();
    });
  });

  it('fails closed with 503 on Gemini timeout and unavailable key', async () => {
    const fastTimeoutProvider = createGeminiProvider({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      timeoutMs: 1,
      maxConcurrency: 1,
    });
    const timeoutMod = createModerationService({ provider: fastTimeoutProvider, enabled: true });

    await assert.rejects(
      () => timeoutMod.moderateMessage('Normal cricket comment'),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
    );

    const noKeyProvider = createGeminiProvider({
      apiKey: '',
      model: env.GEMINI_MODEL,
      timeoutMs: 5000,
    });
    const noKeyMod = createModerationService({ provider: noKeyProvider, enabled: true });
    await assert.rejects(
      () => noKeyMod.moderateMessage('Normal cricket comment'),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
    );
  });
});
