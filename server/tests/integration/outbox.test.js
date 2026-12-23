import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createOutboxDispatcher } from '../../src/events/outbox-dispatcher.js';
import { createRedisPublisher } from '../../src/events/redis.publisher.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';
import { startOutboxWorker } from '../../src/workers/outbox.worker.js';

async function createMatch(prisma, matchId) {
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
      title: `Outbox Test ${matchId}`,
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
}

async function cleanupMatch(prisma, matchId) {
  await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
  await prisma.ball.deleteMany({ where: { matchId } });
  await prisma.matchOver.deleteMany({ where: { matchId } });
  await prisma.innings.deleteMany({ where: { matchId } });
  await prisma.match.deleteMany({ where: { id: matchId } });
}

describe('Phase 5 Integration: Outbox Reliability, Ordering & Recovery', () => {
  let prisma;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchIds = [];

  before(async () => {
    prisma = await connectDatabase();
  });

  after(async () => {
    for (const id of matchIds) {
      await cleanupMatch(prisma, id);
    }
    await disconnectDatabase();
  });

  it('creates deterministic OutboxEvent with aggregateSeq, enforces single dispatcher lock, and publishes in order', async () => {
    const matchId = `ob_order_${suffix}`;
    matchIds.push(matchId);
    await createMatch(prisma, matchId);

    for (let i = 0; i < 3; i += 1) {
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

    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: matchId },
      orderBy: { aggregateSeq: 'asc' },
    });
    assert.equal(events.length, 3);
    assert.deepEqual(
      events.map((e) => [e.aggregateType, e.aggregateSeq, e.eventKey]),
      [
        ['MATCH', 1, `ball:${matchId}:1`],
        ['MATCH', 2, `ball:${matchId}:2`],
        ['MATCH', 3, `ball:${matchId}:3`],
      ]
    );

    const lockKey = 74000000 + Math.floor(Math.random() * 100000);
    const w1 = await startOutboxWorker({
      lockKey,
      pollIntervalMs: 50,
      disconnectOnStop: false,
    });
    assert.equal(w1.acquired, true);

    const w2 = await startOutboxWorker({
      lockKey,
      pollIntervalMs: 50,
      disconnectOnStop: false,
    });
    assert.equal(w2.acquired, false);

    await new Promise((r) => setTimeout(r, 250));
    await w1.stop('test');

    const afterEvents = await prisma.outboxEvent.findMany({
      where: { aggregateId: matchId },
      orderBy: { aggregateSeq: 'asc' },
    });
    assert.ok(afterEvents.every((e) => e.status === 'PUBLISHED' && e.publishedAt !== null));
  });

  it('retries failed Redis publishes, preserves per-match order, and recovers stale PROCESSING events', async () => {
    const matchId = `ob_retry_${suffix}`;
    matchIds.push(matchId);
    await createMatch(prisma, matchId);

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

    // Simulate Redis failure on first attempt
    let failMode = true;
    const realPublisher = createRedisPublisher({ url: env.REDIS_URL });
    await realPublisher.connect();

    try {
      const publishedOrder = [];
      const flakyPublisher = {
        publishMatchNotification: async (id, envelope) => {
          if (failMode) {
            throw new Error('Simulated Redis outage');
          }
          if (id === matchId) {
            publishedOrder.push(envelope.seq);
          }
          return realPublisher.publishMatchNotification(id, envelope);
        },
      };

      const dispatcher = createOutboxDispatcher({
        publisher: flakyPublisher,
        maxAttempts: 5,
        baseRetryDelayMs: 20,
        staleTimeoutMs: 50,
      });

      const firstPass = await dispatcher.dispatchOnce();
      assert.ok(firstPass.failed >= 1);
      assert.equal(firstPass.published, 0);

      // Verify seq 1 and seq 2 remain PENDING (seq 2 blocked behind seq 1)
      const afterFail = await prisma.outboxEvent.findMany({
        where: { aggregateId: matchId },
        orderBy: { aggregateSeq: 'asc' },
      });
      assert.equal(afterFail[0].status, 'PENDING');
      assert.equal(afterFail[0].attempts, 1);
      assert.equal(afterFail[1].status, 'PENDING');

      // Simulate stale PROCESSING crash on seq 1
      await prisma.outboxEvent.update({
        where: { id: afterFail[0].id },
        data: {
          status: 'PROCESSING',
          claimedAt: new Date(Date.now() - 10000),
        },
      });

      // Recover Redis and wait past retry delay
      failMode = false;
      await new Promise((r) => setTimeout(r, 60));

      const recoveryPass1 = await dispatcher.dispatchOnce();
      assert.ok(recoveryPass1.published >= 1);
      const recoveryPass2 = await dispatcher.dispatchOnce();
      assert.ok(recoveryPass2.published >= 1);
      assert.deepEqual(publishedOrder, [1, 2]);
    } finally {
      await realPublisher.close();
    }
  });
});
