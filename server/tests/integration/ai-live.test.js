import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { env, parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createGeminiProvider } from '../../src/ai/gemini.provider.js';
import { createCommentaryService } from '../../src/ai/commentary/commentary.service.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';

const hasLiveKey = Boolean(env.GEMINI_API_KEY && !env.GEMINI_API_KEY.startsWith('replace-with'));

describe('Phase 8 Live Gemini AI Integration (Commentary + Ask the Match)', { skip: !hasLiveKey }, () => {
  let prisma;
  let serverInstance;
  let baseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `ai_live_${suffix}`;
  let strikerName;

  before(async () => {
    prisma = await connectDatabase();
    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
      REDIS_ENABLED: 'false',
      AI_REQUEST_TIMEOUT_MS: '25000',
    });

    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    baseUrl = `http://127.0.0.1:${port}`;

    const india = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
    const australia = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });
    const indPlayers = await prisma.player.findMany({
      where: { teamId: india.id },
      orderBy: { battingOrder: 'asc' },
    });
    const ausPlayers = await prisma.player.findMany({
      where: { teamId: australia.id },
      orderBy: { battingOrder: 'asc' },
    });
    strikerName = indPlayers[0].name;

    await prisma.match.create({
      data: {
        id: matchId,
        title: `Live AI Match ${suffix}`,
        homeTeamId: india.id,
        awayTeamId: australia.id,
        status: 'LIVE',
        currentInnings: 1,
        lastBallSeq: 0,
      },
    });
    const inn = await prisma.innings.create({
      data: {
        matchId,
        inningsNumber: 1,
        battingTeamId: india.id,
        bowlingTeamId: australia.id,
        status: 'IN_PROGRESS',
        strikerId: indPlayers[0].id,
        nonStrikerId: indPlayers[1].id,
        currentBowlerId: ausPlayers[10].id,
      },
    });
    await prisma.matchOver.create({
      data: { matchId, inningsId: inn.id, overNumber: 1, status: 'OPEN' },
    });

    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 6,
        extraRuns: 0,
        totalRuns: 6,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
    });
  });

  after(async () => {
    await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.matchOver.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('generates genuine Gemini commentary for a persisted ball and persists GENERATED status', async () => {
    const provider = createGeminiProvider({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      timeoutMs: 25000,
    });
    const svc = createCommentaryService({
      provider,
      providerName: 'gemini',
      modelName: env.GEMINI_MODEL,
    });

    const batch = await svc.runBatchOnce({ concurrency: 1, matchId });
    assert.equal(batch.generated, 1);

    const comm = await prisma.commentary.findFirstOrThrow({
      where: { ball: { matchId } },
    });
    assert.equal(comm.status, 'GENERATED');
    assert.ok(comm.text && comm.text.length >= 5 && comm.text.length <= 180);
  });

  it('answers top-scorer question via real Gemini', async () => {
    const topRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(topRes.status, 200);
    const topBody = await topRes.json();
    assert.ok(topBody.answer.includes(strikerName) && topBody.answer.includes('6'));
  });

  it('answers current-score question via real Gemini', async () => {
    const scoreRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    assert.equal(scoreRes.status, 200);
    const scoreBody = await scoreRes.json();
    assert.ok(scoreBody.answer.includes('6') && scoreBody.answer.includes('0.1'));
  });

  it('refuses unsupported question via real Gemini', async () => {
    const unsupRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the weather forecast in Mumbai tomorrow?' }),
    });
    assert.equal(unsupRes.status, 200);
    assert.ok((await unsupRes.json()).answer.includes("can't answer"));
  });
});
