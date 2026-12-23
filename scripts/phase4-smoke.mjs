import assert from 'node:assert/strict';
import { env, parseEnv } from '../server/src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../server/src/config/prisma.js';
import { createServer } from '../server/src/server.js';
import { acquireProducerLock } from '../server/src/simulator/simulator.lock.js';
import { startSimulatorWorker } from '../server/src/simulator/simulator.worker.js';
import { signAccessToken } from '../server/src/utils/jwt.js';
import { bootstrapAdmin } from './create-admin.mjs';

async function main() {
  const prisma = await connectDatabase();
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const smokeMatchId = `smoke_sim_${suffix}`;
  const adminEmail = `smoke-admin-${suffix}@example.com`;
  const lockId = 77000000 + Math.floor(Math.random() * 100000);
  let serverInstance = null;
  let worker = null;

  try {
    // 1 & 2. Verify DB & demo match exist
    const demo = await prisma.match.findUnique({ where: { id: 'demo' } });
    assert.ok(demo, 'Seeded demo match not found');
    console.log('[PASS] Database connected and demo match verified');

    // Create isolated smoke match so demo match stays clean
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
        id: smokeMatchId,
        title: `Phase 4 Smoke Match ${suffix}`,
        homeTeamId: india.id,
        awayTeamId: australia.id,
        status: 'LIVE',
        currentInnings: 1,
        lastBallSeq: 0,
      },
    });
    const innings = await prisma.innings.create({
      data: {
        matchId: smokeMatchId,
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
      data: { matchId: smokeMatchId, inningsId: innings.id, overNumber: 1, status: 'OPEN' },
    });

    // 3, 4, 5. Start simulator worker, verify lock, verify second lock rejected
    worker = await startSimulatorWorker({
      matchId: smokeMatchId,
      intervalMs: 400,
      lockId,
      connectionString: env.DATABASE_URL,
      enabled: true,
      disconnectOnStop: false,
    });
    assert.equal(worker.started, true);
    assert.equal(worker.acquired, true);
    console.log('[PASS] Simulator worker started and acquired advisory lock');

    const secondLock = await acquireProducerLock(env.DATABASE_URL, lockId);
    assert.equal(secondLock.acquired, false);
    console.log('[PASS] Second producer lock acquisition rejected');

    // 6, 7, 8, 9. Wait for deliveries and verify seq, OutboxEvent, Commentary PENDING
    await new Promise((r) => setTimeout(r, 1300));
    const balls = await prisma.ball.findMany({
      where: { matchId: smokeMatchId },
      orderBy: { seq: 'asc' },
    });
    assert.ok(balls.length >= 2, `Expected >=2 balls, got ${balls.length}`);
    for (let i = 1; i < balls.length; i += 1) {
      assert.equal(balls[i].seq, balls[i - 1].seq + 1);
    }

    const outboxCount = await prisma.outboxEvent.count({
      where: { aggregateId: smokeMatchId, status: 'PENDING' },
    });
    const commCount = await prisma.commentary.count({
      where: { ball: { matchId: smokeMatchId }, status: 'PENDING' },
    });
    assert.equal(outboxCount, balls.length);
    assert.equal(commCount, balls.length);
    console.log(`[PASS] Persisted ${balls.length} balls with monotonic seq, OutboxEvent, and Commentary PENDING`);

    // 10, 11, 12. Start HTTP server and verify /api/matches, /api/matches/:id/balls, and pause/resume
    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    const baseUrl = `http://127.0.0.1:${port}`;

    const matchesRes = await fetch(`${baseUrl}/api/matches`);
    assert.equal(matchesRes.status, 200);
    const matchesBody = await matchesRes.json();
    assert.ok(matchesBody.matches.some((m) => m.id === smokeMatchId));
    console.log('[PASS] GET /api/matches verified');

    const ballsRes = await fetch(`${baseUrl}/api/matches/${smokeMatchId}/balls?since=0`);
    assert.equal(ballsRes.status, 200);
    const ballsBody = await ballsRes.json();
    assert.ok(ballsBody.balls.length >= balls.length);
    console.log('[PASS] GET /api/matches/:id/balls verified');

    const admin = await bootstrapAdmin({
      email: adminEmail,
      password: 'SmokeAdminPass123!',
      name: 'Smoke Admin',
    });
    const adminToken = signAccessToken(admin.user.id);

    const pauseRes = await fetch(`${baseUrl}/api/matches/${smokeMatchId}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: 'pause' }),
    });
    assert.equal(pauseRes.status, 200);
    assert.equal((await pauseRes.json()).match.status, 'PAUSED');

    const resumeRes = await fetch(`${baseUrl}/api/matches/${smokeMatchId}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: 'resume' }),
    });
    assert.equal(resumeRes.status, 200);
    assert.equal((await resumeRes.json()).match.status, 'LIVE');
    console.log('[PASS] Admin pause/resume verified');

    console.log('All Phase 4 smoke tests passed.');
  } finally {
    if (worker) {
      await worker.stop('smoke-complete');
    }
    await prisma.commentary.deleteMany({ where: { ball: { matchId: smokeMatchId } } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: smokeMatchId } });
    await prisma.ball.deleteMany({ where: { matchId: smokeMatchId } });
    await prisma.matchOver.deleteMany({ where: { matchId: smokeMatchId } });
    await prisma.innings.deleteMany({ where: { matchId: smokeMatchId } });
    await prisma.match.deleteMany({ where: { id: smokeMatchId } });
    await prisma.user.deleteMany({ where: { email: adminEmail } });
    if (serverInstance) {
      await serverInstance.shutdown('smoke-complete');
    } else {
      await disconnectDatabase();
    }
    console.log('[PASS] Clean shutdown complete');
  }
}

await main();
