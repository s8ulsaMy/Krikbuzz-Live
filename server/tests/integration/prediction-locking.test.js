import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';

describe('Phase 6 Concurrency: Atomic Prediction Locking', () => {
  let prisma;
  let serverInstance;
  let baseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `pred_lock_${suffix}`;
  const fanEmail = `lock-fan-${suffix}@example.com`;
  let fanToken;
  let inningsId;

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
        title: `Lock Test ${suffix}`,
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
    inningsId = innings.id;
    await prisma.matchOver.create({
      data: { matchId, inningsId: innings.id, overNumber: 1, status: 'OPEN' },
    });

    const res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'Password123!', name: 'Lock Fan' }),
    });
    fanToken = (await res.json()).token;
  });

  after(async () => {
    await prisma.prediction.deleteMany({ where: { over: { matchId } } });
    await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.matchOver.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { email: fanEmail } });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('allows only 1 prediction out of 10 concurrent submissions from the same user', async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
          body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
        })
      )
    );

    const statuses = responses.map((r) => r.status);
    const created = statuses.filter((s) => s === 201).length;
    const conflicts = statuses.filter((s) => s === 409).length;
    assert.equal(created, 1);
    assert.equal(conflicts, 9);
  });

  it('serializes concurrent prediction submission and first-ball delivery without deadlocks', async () => {
    // Advance over 1 by 1 ball so over 2 is OPEN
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
    // Complete over 1 (5 more legal balls)
    for (let i = 0; i < 5; i += 1) {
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
    }

    // Now over 2 is OPEN. Race first-ball delivery of over 2 against prediction for over 2
    const [ballResult, predRes] = await Promise.all([
      recordSimulatedDelivery(matchId, {
        deliveryOverride: {
          batterRuns: 4,
          extraRuns: 0,
          totalRuns: 4,
          extraType: null,
          isLegal: true,
          isWicket: false,
        },
      }),
      fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' }),
      }),
    ]);

    assert.equal(ballResult.skipped, false);
    assert.ok([201, 409].includes(predRes.status));

    const over2 = await prisma.matchOver.findUniqueOrThrow({
      where: { inningsId_overNumber: { inningsId, overNumber: 2 } },
    });
    assert.equal(over2.status, 'IN_PROGRESS');

    const countInOver2 = await prisma.prediction.count({ where: { overId: over2.id } });
    assert.equal(countInOver2, predRes.status === 201 ? 1 : 0);
  });
});
