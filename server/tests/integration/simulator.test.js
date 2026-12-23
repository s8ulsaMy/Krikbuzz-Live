import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';
import { acquireProducerLock } from '../../src/simulator/simulator.lock.js';
import { startSimulatorWorker } from '../../src/simulator/simulator.worker.js';

async function createIsolatedMatch(prisma, suffix, status = 'LIVE') {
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

  const match = await prisma.match.create({
    data: {
      id: `test_sim_${suffix}`,
      title: `Simulator Test Match ${suffix}`,
      homeTeamId: india.id,
      awayTeamId: australia.id,
      status,
      currentInnings: 1,
      lastBallSeq: 0,
    },
  });

  const innings = await prisma.innings.create({
    data: {
      matchId: match.id,
      inningsNumber: 1,
      battingTeamId: india.id,
      bowlingTeamId: australia.id,
      status: 'IN_PROGRESS',
      strikerId: indPlayers[0].id,
      nonStrikerId: indPlayers[1].id,
      currentBowlerId: ausPlayers[10].id,
      nextBatterOrder: 3,
      startedAt: new Date(),
    },
  });

  await prisma.matchOver.create({
    data: {
      matchId: match.id,
      inningsId: innings.id,
      overNumber: 1,
      status: 'OPEN',
    },
  });

  return { match, innings, indPlayers, ausPlayers };
}

async function cleanupMatch(prisma, matchId) {
  await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
  await prisma.ball.deleteMany({ where: { matchId } });
  await prisma.matchOver.deleteMany({ where: { matchId } });
  await prisma.innings.deleteMany({ where: { matchId } });
  await prisma.match.deleteMany({ where: { id: matchId } });
}

describe('Simulator & Atomic Ball Persistence Integration', () => {
  let prisma;
  const createdMatchIds = [];
  const baseSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;

  before(async () => {
    prisma = await connectDatabase();
  });

  after(async () => {
    for (const matchId of createdMatchIds) {
      await cleanupMatch(prisma, matchId);
    }
    await disconnectDatabase();
  });

  it('persists balls atomically with OutboxEvent and Commentary PENDING, and handles concurrency', async () => {
    const { match } = await createIsolatedMatch(prisma, `conc_${baseSuffix}`);
    createdMatchIds.push(match.id);

    // 5 concurrent deliveries
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        recordSimulatedDelivery(match.id, {
          deliveryOverride: {
            batterRuns: 1,
            extraRuns: 0,
            totalRuns: 1,
            extraType: null,
            isLegal: true,
            isWicket: false,
          },
        })
      )
    );

    const seqs = results.map((r) => r.ball.seq).sort((a, b) => a - b);
    assert.deepEqual(seqs, [1, 2, 3, 4, 5]);

    const updatedMatch = await prisma.match.findUnique({ where: { id: match.id } });
    assert.equal(updatedMatch.lastBallSeq, 5);

    const outbox = await prisma.outboxEvent.findMany({ where: { aggregateId: match.id } });
    assert.equal(outbox.length, 5);
    for (const evt of outbox) {
      assert.equal(evt.status, 'PENDING');
      assert.equal(evt.eventType, 'ball.created');
      assert.ok(evt.eventKey.startsWith(`ball:${match.id}:`));
    }

    const comms = await prisma.commentary.findMany({ where: { ball: { matchId: match.id } } });
    assert.equal(comms.length, 5);
    assert.ok(comms.every((c) => c.status === 'PENDING'));
  });

  it('rolls back failed delivery without consuming Match.lastBallSeq', async () => {
    const { match } = await createIsolatedMatch(prisma, `rb_${baseSuffix}`);
    createdMatchIds.push(match.id);

    await assert.rejects(() =>
      recordSimulatedDelivery(match.id, {
        deliveryOverride: {
          batterRuns: 4,
          extraRuns: 0,
          totalRuns: 6, // invalid arithmetic
          extraType: null,
          isLegal: true,
          isWicket: false,
        },
      })
    );

    const m = await prisma.match.findUnique({ where: { id: match.id } });
    assert.equal(m.lastBallSeq, 0);
    assert.equal(await prisma.ball.count({ where: { matchId: match.id } }), 0);
  });

  it('handles wides, no-balls, byes, over completion, and over status transitions', async () => {
    const { match, innings } = await createIsolatedMatch(prisma, `overs_${baseSuffix}`);
    createdMatchIds.push(match.id);

    // 1 wide (illegal)
    await recordSimulatedDelivery(match.id, {
      deliveryOverride: {
        batterRuns: 0,
        extraRuns: 1,
        totalRuns: 1,
        extraType: 'WIDE',
        isLegal: false,
        isWicket: false,
      },
    });
    // 1 no-ball (illegal)
    await recordSimulatedDelivery(match.id, {
      deliveryOverride: {
        batterRuns: 2,
        extraRuns: 1,
        totalRuns: 3,
        extraType: 'NO_BALL',
        isLegal: false,
        isWicket: false,
      },
    });

    // Over 1 should be IN_PROGRESS with 0 legal balls, Over 2 should be OPEN
    let over1 = await prisma.matchOver.findUnique({
      where: { inningsId_overNumber: { inningsId: innings.id, overNumber: 1 } },
    });
    let over2 = await prisma.matchOver.findUnique({
      where: { inningsId_overNumber: { inningsId: innings.id, overNumber: 2 } },
    });
    assert.equal(over1.status, 'IN_PROGRESS');
    assert.equal(over1.legalBalls, 0);
    assert.equal(over2.status, 'OPEN');

    // 5 legal dots + 1 legal bye -> completes over 1
    for (let i = 0; i < 5; i += 1) {
      await recordSimulatedDelivery(match.id, {
        deliveryOverride: {
          batterRuns: 0,
          extraRuns: 0,
          totalRuns: 0,
          extraType: null,
          isLegal: true,
          isWicket: false,
        },
      });
    }
    await recordSimulatedDelivery(match.id, {
      deliveryOverride: {
        batterRuns: 0,
        extraRuns: 1,
        totalRuns: 1,
        extraType: 'BYE',
        isLegal: true,
        isWicket: false,
      },
    });

    over1 = await prisma.matchOver.findUnique({
      where: { inningsId_overNumber: { inningsId: innings.id, overNumber: 1 } },
    });
    assert.equal(over1.status, 'COMPLETED');
    assert.equal(over1.legalBalls, 6);
    assert.equal(over1.totalRuns, 5);
  });

  it('cancels unused OPEN over on early 10-wicket all-out, starts innings 2, and preserves seq', async () => {
    const { match, innings } = await createIsolatedMatch(prisma, `allout_${baseSuffix}`);
    createdMatchIds.push(match.id);

    for (let w = 0; w < 10; w += 1) {
      const currentInnings = await prisma.innings.findUnique({ where: { id: innings.id } });
      await recordSimulatedDelivery(match.id, {
        deliveryOverride: {
          batterRuns: 0,
          extraRuns: 0,
          totalRuns: 0,
          extraType: null,
          isLegal: true,
          isWicket: true,
          wicketType: 'BOWLED',
          dismissedPlayerId: currentInnings.strikerId,
        },
      });
    }

    const updatedMatch = await prisma.match.findUnique({ where: { id: match.id } });
    assert.equal(updatedMatch.status, 'LIVE');
    assert.equal(updatedMatch.currentInnings, 2);
    assert.equal(updatedMatch.lastBallSeq, 10);

    const inn1 = await prisma.innings.findUnique({ where: { id: innings.id } });
    assert.equal(inn1.status, 'COMPLETED');
    assert.equal(inn1.wickets, 10);

    const cancelledOver = await prisma.matchOver.findUnique({
      where: { inningsId_overNumber: { inningsId: innings.id, overNumber: 3 } },
    });
    assert.equal(cancelledOver.status, 'CANCELLED');

    const inn2 = await prisma.innings.findUnique({
      where: { matchId_inningsNumber: { matchId: match.id, inningsNumber: 2 } },
    });
    assert.equal(inn2.status, 'IN_PROGRESS');
    assert.equal(inn2.battingTeamId, inn1.bowlingTeamId);
    assert.equal(inn2.bowlingTeamId, inn1.battingTeamId);

    // Next ball in innings 2 gets seq 11
    const nextRes = await recordSimulatedDelivery(match.id, {
      deliveryOverride: {
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
    });
    assert.equal(nextRes.ball.seq, 11);
  });

  it('enforces single-producer advisory lock, pause/resume, and measured worker timing', async () => {
    const { match } = await createIsolatedMatch(prisma, `worker_${baseSuffix}`, 'PAUSED');
    createdMatchIds.push(match.id);
    const lockId = 88000000 + Math.floor(Math.random() * 100000);

    const w1 = await startSimulatorWorker({
      matchId: match.id,
      intervalMs: 250,
      lockId,
      connectionString: env.DATABASE_URL,
      enabled: true,
      disconnectOnStop: false,
    });
    assert.equal(w1.started, true);
    assert.equal(w1.acquired, true);

    // Second worker cannot acquire same lock
    const lock2 = await acquireProducerLock(env.DATABASE_URL, lockId);
    assert.equal(lock2.acquired, false);

    // Wait briefly while PAUSED -> 0 balls
    await new Promise((r) => setTimeout(r, 350));
    assert.equal(await prisma.ball.count({ where: { matchId: match.id } }), 0);

    // Resume -> generates balls and measures intervals
    await prisma.match.update({ where: { id: match.id }, data: { status: 'LIVE' } });
    await new Promise((r) => setTimeout(r, 900));

    await w1.stop('test');

    const count = await prisma.ball.count({ where: { matchId: match.id } });
    assert.ok(count >= 2, `Expected at least 2 balls generated, got ${count}`);

    const metrics = w1.scheduler.getMetrics();
    assert.ok(metrics.commitIntervalsMs.length >= 1);
    assert.ok(metrics.commitIntervalsMs.every((gap) => gap < 3000));
  });
});
