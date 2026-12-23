import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';
import { startOutboxWorker } from '../../src/workers/outbox.worker.js';

describe('Phase 6 Integration: Leaderboard Aggregation, Tie-Breakers & Realtime Notifications', () => {
  let prisma;
  let serverInstance;
  let outboxWorker;
  let baseUrl;
  let wsBaseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `lb_test_${suffix}`;
  const emails = [`lb1-${suffix}@example.com`, `lb2-${suffix}@example.com`];
  const tokens = [];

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
      lockKey: 79000000 + Math.floor(Math.random() * 100000),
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
        title: `Leaderboard Test ${suffix}`,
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

    for (const [idx, email] of emails.entries()) {
      const res = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123!', name: `LB Fan ${idx + 1}` }),
      });
      tokens.push((await res.json()).token);
    }
  });

  after(async () => {
    if (outboxWorker) await outboxWorker.stop('test');
    await prisma.prediction.deleteMany({ where: { over: { matchId } } });
    await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.matchOver.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('returns 404 for missing match and empty leaderboard before scoring', async () => {
    const miss = await fetch(`${baseUrl}/api/matches/missing-lb-match/leaderboard`);
    assert.equal(miss.status, 404);

    const empty = await fetch(`${baseUrl}/api/matches/${matchId}/leaderboard`);
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), { leaderboard: [] });
  });

  it('aggregates points, ranks deterministically, and broadcasts leaderboard WS notification', async () => {
    // Fan 1 predicts 0-5 (will be exact 10 pts), Fan 2 predicts 6-10 (will be adjacent 3 pts)
    await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[0]}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    await fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[1]}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });

    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${matchId}&since=0`);
    await new Promise((r) => ws.once('open', r));

    const wsMessages = [];
    ws.on('message', (raw) => wsMessages.push(JSON.parse(raw.toString())));

    // Complete over 1 with 0 runs (6 dots -> bucket 0-5)
    for (let i = 0; i < 6; i += 1) {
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

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (wsMessages.some((m) => m.type === 'leaderboard')) return resolve();
        if (Date.now() > deadline) return reject(new Error('Timed out waiting for leaderboard WS event'));
        setTimeout(check, 25);
      };
      check();
    });

    const lbMsg = wsMessages.find((m) => m.type === 'leaderboard');
    assert.deepEqual(lbMsg, { type: 'leaderboard', matchId, innings: 1, over: 1 });

    const lbRes = await fetch(`${baseUrl}/api/matches/${matchId}/leaderboard`);
    assert.equal(lbRes.status, 200);
    const { leaderboard } = await lbRes.json();
    assert.equal(leaderboard.length, 2);
    assert.equal(leaderboard[0].rank, 1);
    assert.equal(leaderboard[0].name, 'LB Fan 1');
    assert.equal(leaderboard[0].points, 10);
    assert.equal(leaderboard[0].correctPredictions, 1);
    assert.equal(leaderboard[0].completedPredictions, 1);

    assert.equal(leaderboard[1].rank, 2);
    assert.equal(leaderboard[1].name, 'LB Fan 2');
    assert.equal(leaderboard[1].points, 3);
    assert.equal(leaderboard[1].correctPredictions, 0);
    assert.equal(leaderboard[1].completedPredictions, 1);

    await new Promise((r) => {
      ws.once('close', r);
      ws.close();
    });
  });
});
