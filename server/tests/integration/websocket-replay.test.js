import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';
import { startOutboxWorker } from '../../src/workers/outbox.worker.js';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function collectBalls(ws, targetCount, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const items = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${targetCount} balls (got ${items.length})`));
    }, timeoutMs);

    const onMsg = (data) => {
      items.push(JSON.parse(data.toString()));
      if (items.length >= targetCount) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(items);
      }
    };
    ws.on('message', onMsg);
  });
}

describe('Phase 5 Integration: Reconnection, Replay/Live Race & Duplicate/Out-of-Order Notifications', () => {
  let prisma;
  let serverInstance;
  let outboxWorker;
  let wsBaseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `ws_replay_${suffix}`;

  before(async () => {
    prisma = await connectDatabase();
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
        title: `Replay Test ${suffix}`,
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

    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    wsBaseUrl = `ws://127.0.0.1:${port}`;

    outboxWorker = await startOutboxWorker({
      lockKey: 75000000 + Math.floor(Math.random() * 100000),
      pollIntervalMs: 30,
      disconnectOnStop: false,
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

  it('replays 1..5, reconnects with since=5 after 6..10, and handles duplicate/out-of-order notifications', async () => {
    for (let i = 0; i < 5; i += 1) {
      await recordSimulatedDelivery(matchId, {
        deliveryOverride: {
          batterRuns: 1,
          extraRuns: 0,
          totalRuns: 1,
          extraType: null,
          isLegal: true,
          isWicket: false,
        },
      });
    }

    const ws1 = await connectWs(`${wsBaseUrl}/ws?matchId=${matchId}&since=0`);
    const firstBatch = await collectBalls(ws1, 5);
    assert.deepEqual(
      firstBatch.map((b) => b.seq),
      [1, 2, 3, 4, 5]
    );
    await new Promise((r) => {
      ws1.once('close', r);
      ws1.close();
    });

    // Generate 6..10 while disconnected
    for (let i = 0; i < 5; i += 1) {
      await recordSimulatedDelivery(matchId, {
        deliveryOverride: {
          batterRuns: 2,
          extraRuns: 0,
          totalRuns: 2,
          extraType: null,
          isLegal: true,
          isWicket: false,
        },
      });
    }

    // Reconnect with since=5 -> receives 6..10
    const ws2 = await connectWs(`${wsBaseUrl}/ws?matchId=${matchId}&since=5`);
    const secondBatch = await collectBalls(ws2, 5);
    assert.deepEqual(
      secondBatch.map((b) => b.seq),
      [6, 7, 8, 9, 10]
    );

    // Inject duplicate and out-of-order notifications while committing seq 11, 12
    const livePromise = collectBalls(ws2, 2);
    serverInstance.wsManager.eventBus.dispatchNotification(matchId, {
      type: 'ball.created',
      matchId,
      seq: 10,
      eventKey: `ball:${matchId}:10`,
    });
    serverInstance.wsManager.eventBus.dispatchNotification(matchId, {
      type: 'ball.created',
      matchId,
      seq: 12,
      eventKey: `ball:${matchId}:12`,
    });

    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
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

    const liveBatch = await livePromise;
    assert.deepEqual(
      liveBatch.map((b) => b.seq),
      [11, 12]
    );

    await new Promise((r) => {
      ws2.once('close', r);
      ws2.close();
    });
  });
});
