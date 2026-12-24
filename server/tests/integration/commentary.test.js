import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';
import { startOutboxWorker } from '../../src/workers/outbox.worker.js';
import { createCommentaryService } from '../../src/ai/commentary/commentary.service.js';
import {
  claimPendingCommentaryBatch,
  saveGeneratedCommentary,
} from '../../src/ai/commentary/commentary.repository.js';

describe('Phase 8 Integration: Commentary Worker, Non-Blocking Delivery & Realtime Broadcast', () => {
  let prisma;
  let serverInstance;
  let outboxWorker;
  let baseUrl;
  let wsBaseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `comm_test_${suffix}`;

  before(async () => {
    prisma = await connectDatabase();
    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;

    outboxWorker = await startOutboxWorker({
      lockKey: 79950000 + Math.floor(Math.random() * 100000),
      pollIntervalMs: 30,
      disconnectOnStop: false,
    });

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

    await prisma.match.create({
      data: {
        id: matchId,
        title: `Commentary Test ${suffix}`,
        homeTeamId: india.id,
        awayTeamId: australia.id,
        status: 'LIVE',
        currentInnings: 1,
        lastBallSeq: 0,
      },
    });
    const innings = await prisma.innings.create({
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
      data: { matchId, inningsId: innings.id, overNumber: 1, status: 'OPEN' },
    });
  });

  after(async () => {
    if (outboxWorker) await outboxWorker.stop('test');
    await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.matchOver.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('delivers ball immediately without waiting for slow AI, then broadcasts commentary.generated and serves history API', async () => {
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${matchId}&since=0`);
    await new Promise((r) => ws.once('open', r));

    const wsEvents = [];
    ws.on('message', (d) => wsEvents.push(JSON.parse(d.toString())));

    // Commit ball 1 -> ball WS event arrives even before AI commentary runs
    const ballRes = await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
    });

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (wsEvents.some((e) => e.type === 'ball' && e.seq === 1)) return resolve();
        if (Date.now() > deadline) return reject(new Error('Timed out waiting for ball event'));
        setTimeout(check, 20);
      };
      check();
    });

    // Now run commentary service with a simulated 150ms AI delay
    const commentarySvc = createCommentaryService({
      provider: {
        generateStructuredJson: async () => {
          await new Promise((r) => setTimeout(r, 150));
          return { commentary: 'Four runs from the delivery! A boundary for the batting side.' };
        },
      },
      providerName: 'mock-test',
      modelName: 'test-model',
    });

    await commentarySvc.runBatchOnce({ concurrency: 2, matchId });

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (wsEvents.some((e) => e.type === 'commentary' && e.seq === 1)) return resolve();
        if (Date.now() > deadline) return reject(new Error('Timed out waiting for commentary event'));
        setTimeout(check, 20);
      };
      check();
    });

    const commEvt = wsEvents.find((e) => e.type === 'commentary' && e.seq === 1);
    assert.equal(commEvt.matchId, matchId);
    assert.equal(commEvt.ballId, ballRes.ball.id);
    assert.equal(commEvt.commentary, 'Four runs from the delivery! A boundary for the batting side.');

    // Verify GET /api/matches/:id/commentary?since=0
    const histRes = await fetch(`${baseUrl}/api/matches/${matchId}/commentary?since=0`);
    assert.equal(histRes.status, 200);
    const histBody = await histRes.json();
    assert.equal(histBody.commentary.length, 1);
    assert.equal(histBody.commentary[0].status, 'GENERATED');
    assert.equal(histBody.commentary[0].seq, 1);

    await new Promise((r) => {
      ws.once('close', r);
      ws.close();
    });
  });

  it('prevents concurrent duplicate claims, retries transient 429/503, and marks FAILED after maxAttempts', async () => {
    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
    });

    // Concurrent claim: only one claimer gets the PENDING record
    const [claimA, claimB] = await Promise.all([
      claimPendingCommentaryBatch({ limit: 5, matchId }),
      claimPendingCommentaryBatch({ limit: 5, matchId }),
    ]);
    const totalClaimed = claimA.length + claimB.length;
    assert.equal(totalClaimed, 1);

    const claimedRecord = claimA[0] || claimB[0];
    // Wrong claimToken cannot overwrite
    const staleSave = await saveGeneratedCommentary({
      commentaryId: claimedRecord.id,
      claimToken: 'wrong-token',
      text: 'Should not save',
      provider: 'test',
      model: 'test',
    });
    assert.equal(staleSave.saved, false);

    // Exhaust retries on transient 503 -> status becomes FAILED
    const failingSvc = createCommentaryService({
      provider: {
        generateStructuredJson: async () => {
          const err = new Error('Transient 503');
          err.status = 503;
          throw err;
        },
      },
      maxAttempts: 2,
      retryBaseMs: 1,
      maxDelayMs: 5,
    });

    // First failure (attempts=1 < 2 -> back to PENDING)
    const r1 = await failingSvc.processClaimedRecord(claimedRecord);
    assert.equal(r1.status, 'RETRY');

    await new Promise((r) => setTimeout(r, 20));
    // Claim again (attempts=2) and fail -> FAILED
    const secondClaim = await claimPendingCommentaryBatch({ limit: 5, matchId });
    assert.equal(secondClaim.length, 1);
    const r2 = await failingSvc.processClaimedRecord(secondClaim[0]);
    assert.equal(r2.status, 'FAILED');

    const dbComm = await prisma.commentary.findUniqueOrThrow({ where: { id: claimedRecord.id } });
    assert.equal(dbComm.status, 'FAILED');
  });
});
