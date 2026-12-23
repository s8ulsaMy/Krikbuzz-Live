import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { scoreCompletedOver } from '../../src/predictions/prediction.service.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';
import { signAccessToken } from '../../src/utils/jwt.js';
import { bootstrapAdmin } from '../../../scripts/create-admin.mjs';

describe('Phase 6 Integration: Predictions Submission, Scoring & VOID Handling', () => {
  let prisma;
  let serverInstance;
  let baseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `pred_test_${suffix}`;
  const fan1Email = `pred-fan1-${suffix}@example.com`;
  const fan2Email = `pred-fan2-${suffix}@example.com`;
  const fan3Email = `pred-fan3-${suffix}@example.com`;
  const adminEmail = `pred-admin-${suffix}@example.com`;
  let fan1Token;
  let fan2Token;
  let fan3Token;
  let adminToken;
  let fan1Id;
  let innings1Id;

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
        title: `Prediction Test ${suffix}`,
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
    innings1Id = innings.id;
    await prisma.matchOver.create({
      data: { matchId, inningsId: innings.id, overNumber: 1, status: 'OPEN' },
    });

    for (const [email, name] of [
      [fan1Email, 'Fan One'],
      [fan2Email, 'Fan Two'],
      [fan3Email, 'Fan Three'],
    ]) {
      const res = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123!', name }),
      });
      const body = await res.json();
      if (email === fan1Email) {
        fan1Token = body.token;
        fan1Id = body.user.id;
      } else if (email === fan2Email) {
        fan2Token = body.token;
      } else {
        fan3Token = body.token;
      }
    }

    const admin = await bootstrapAdmin({
      email: adminEmail,
      password: 'AdminPassword123!',
      name: 'Pred Admin',
    });
    adminToken = signAccessToken(admin.user.id);
  });

  after(async () => {
    await prisma.prediction.deleteMany({ where: { over: { matchId } } });
    await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.matchOver.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({
      where: { email: { in: [fan1Email, fan2Email, fan3Email, adminEmail] } },
    });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('validates auth, FAN role, payload, duplicates, and over status on POST /predictions', async () => {
    // 401 unauthenticated
    const unauth = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(unauth.status, 401);

    // 403 ADMIN cannot bypass FAN rules
    const adminRes = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(adminRes.status, 403);

    // 400 invalid inputs
    for (const badBody of [
      { innings: 1, over: 1, bucket: 'invalid' },
      { innings: 0, over: 1, bucket: '0-5' },
      { innings: 1, over: 0, bucket: '0-5' },
      { innings: 1, over: 1, bucket: '0-5', extra: true },
    ]) {
      const badRes = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
        body: JSON.stringify(badBody),
      });
      assert.equal(badRes.status, 400);
    }

    // 404 missing match / missing over
    const missMatch = await fetch(`${baseUrl}/api/matches/missing-match-xyz/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(missMatch.status, 404);

    const missOver = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
      body: JSON.stringify({ innings: 1, over: 99, bucket: '0-5' }),
    });
    assert.equal(missOver.status, 404);

    // 201 valid FAN submissions for over 1 (OPEN)
    const ok1 = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(ok1.status, 201);
    const body1 = await ok1.json();
    assert.equal(body1.prediction.bucket, '6-10');
    assert.equal(body1.prediction.status, 'pending');
    assert.equal(body1.prediction.points, 0);

    // 409 duplicate prediction
    const dup = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    assert.equal(dup.status, 409);

    // Fan 2 predicts 0-5, Fan 3 predicts 11+ on same OPEN over 1
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan2Token}` },
          body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
        })
      ).status,
      201
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan3Token}` },
          body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
        })
      ).status,
      201
    );
  });

  it('locks over on first ball, scores idempotently on completion with extras, and voids cancelled overs', async () => {
    // 1st delivery: wide (1 extra, illegal) -> over 1 becomes IN_PROGRESS, over 2 becomes OPEN
    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 0,
        extraRuns: 1,
        totalRuns: 1,
        extraType: 'WIDE',
        isLegal: false,
        isWicket: false,
      },
    });

    // Over 1 is IN_PROGRESS -> prediction rejected (409)
    const lockedRes = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(lockedRes.status, 409);

    // Partial over is NOT scored
    const over1 = await prisma.matchOver.findUniqueOrThrow({
      where: { inningsId_overNumber: { inningsId: innings1Id, overNumber: 1 } },
    });
    const partialScore = await scoreCompletedOver(over1.id);
    assert.equal(partialScore.updated, false);

    // Fan 1 predicts over 2 (which is now OPEN) as 0-5
    const over2Pred = await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }),
    });
    assert.equal(over2Pred.status, 201);

    // Complete over 1: 1 no-ball (1 extra + 2 batter = 3) + 6 legal singles (6) -> total = 1 + 3 + 6 = 10 -> bucket "6-10"
    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 2,
        extraRuns: 1,
        totalRuns: 3,
        extraType: 'NO_BALL',
        isLegal: false,
        isWicket: false,
      },
    });
    for (let i = 0; i < 6; i += 1) {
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

    // Verify scored points: Fan1 (6-10 -> 10), Fan2 (0-5 -> 3), Fan3 (11+ -> 3)
    const scoredPreds = await prisma.prediction.findMany({
      where: { overId: over1.id },
      include: { user: true },
    });
    const byEmail = new Map(scoredPreds.map((p) => [p.user.email, p]));
    assert.equal(byEmail.get(fan1Email).status, 'SCORED');
    assert.equal(byEmail.get(fan1Email).points, 10);
    assert.equal(byEmail.get(fan2Email).points, 3);
    assert.equal(byEmail.get(fan3Email).points, 3);

    // Concurrent repeated scoring calls award no additional points
    const repeatResults = await Promise.all([
      scoreCompletedOver(over1.id),
      scoreCompletedOver(over1.id),
    ]);
    assert.ok(repeatResults.every((r) => r.updated === false));

    // Completed over rejects new predictions
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
          body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
        })
      ).status,
      409
    );

    // Trigger 6 wickets in over 2 (all 6 legal balls) -> over 2 completes & is scored
    for (let w = 0; w < 6; w += 1) {
      const curInn = await prisma.innings.findUniqueOrThrow({ where: { id: innings1Id } });
      await recordSimulatedDelivery(matchId, {
        deliveryOverride: {
          batterRuns: 0,
          extraRuns: 0,
          totalRuns: 0,
          extraType: null,
          isLegal: true,
          isWicket: true,
          wicketType: 'BOWLED',
          dismissedPlayerId: curInn.strikerId,
        },
      });
    }

    // 7th wicket on ball 1 of over 3 -> over 3 becomes IN_PROGRESS and over 4 becomes OPEN
    const innBeforeOver3 = await prisma.innings.findUniqueOrThrow({ where: { id: innings1Id } });
    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        extraType: null,
        isLegal: true,
        isWicket: true,
        wicketType: 'BOWLED',
        dismissedPlayerId: innBeforeOver3.strikerId,
      },
    });

    // Fan 1 predicts over 4 (which is OPEN)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan1Token}` },
          body: JSON.stringify({ innings: 1, over: 4, bucket: '6-10' }),
        })
      ).status,
      201
    );

    // Take remaining 3 wickets in over 3 -> innings completes, over 3 is COMPLETED, over 4 is CANCELLED and prediction becomes VOID
    for (let w = 0; w < 3; w += 1) {
      const curInn = await prisma.innings.findUniqueOrThrow({ where: { id: innings1Id } });
      await recordSimulatedDelivery(matchId, {
        deliveryOverride: {
          batterRuns: 0,
          extraRuns: 0,
          totalRuns: 0,
          extraType: null,
          isLegal: true,
          isWicket: true,
          wicketType: 'BOWLED',
          dismissedPlayerId: curInn.strikerId,
        },
      });
    }

    const over4 = await prisma.matchOver.findUniqueOrThrow({
      where: { inningsId_overNumber: { inningsId: innings1Id, overNumber: 4 } },
    });
    assert.equal(over4.status, 'CANCELLED');

    const voidedPred = await prisma.prediction.findUniqueOrThrow({
      where: { userId_overId: { userId: fan1Id, overId: over4.id } },
    });
    assert.equal(voidedPred.status, 'VOID');
    assert.equal(voidedPred.points, 0);
  });
});
