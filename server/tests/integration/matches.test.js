import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createServer } from '../../src/server.js';
import { signAccessToken } from '../../src/utils/jwt.js';
import { bootstrapAdmin } from '../../../scripts/create-admin.mjs';

describe('Matches, Balls & Admin Simulation APIs', () => {
  let prisma;
  let serverInstance;
  let baseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `api_match_${suffix}`;
  const fanEmail = `api-fan-${suffix}@example.com`;
  const adminEmail = `api-admin-${suffix}@example.com`;
  let fanToken;
  let adminToken;

  before(async () => {
    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    prisma = await connectDatabase();
    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    baseUrl = `http://127.0.0.1:${port}`;

    // Create isolated test match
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
        title: `API Test Match ${suffix}`,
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
    const over = await prisma.matchOver.create({
      data: { matchId, inningsId: innings.id, overNumber: 1, status: 'IN_PROGRESS' },
    });
    for (let s = 1; s <= 3; s += 1) {
      await prisma.ball.create({
        data: {
          matchId,
          inningsId: innings.id,
          overId: over.id,
          seq: s,
          overNumber: 1,
          deliveryNumber: s,
          legalBallNumber: s,
          strikerId: indPlayers[0].id,
          nonStrikerId: indPlayers[1].id,
          bowlerId: ausPlayers[10].id,
          batterRuns: 1,
          extraRuns: 0,
          totalRuns: 1,
          isLegal: true,
          isWicket: false,
        },
      });
    }

    // Create FAN & ADMIN
    const fanRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'FanPassword123!', name: 'API Fan' }),
    });
    fanToken = (await fanRes.json()).token;

    const adminRes = await bootstrapAdmin({
      email: adminEmail,
      password: 'AdminPassword123!',
      name: 'API Admin',
    });
    adminToken = signAccessToken(adminRes.user.id);
  });

  after(async () => {
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.matchOver.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    await prisma.user.deleteMany({ where: { email: { in: [fanEmail, adminEmail] } } });
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('GET /api/matches returns matches including demo with DB-derived score fields', async () => {
    const res = await fetch(`${baseUrl}/api/matches`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.matches));
    const demo = body.matches.find((m) => m.id === 'demo');
    assert.ok(demo, 'Expected demo match in GET /api/matches');
    assert.ok(typeof demo.score.runs === 'number');
    assert.ok(typeof demo.score.overs === 'string');
    assert.ok(typeof demo.score.runRate === 'number');
  });

  it('GET /api/matches/:id/balls?since=... returns ordered balls > since and validates query', async () => {
    const allRes = await fetch(`${baseUrl}/api/matches/${matchId}/balls?since=0`);
    assert.equal(allRes.status, 200);
    const allBody = await allRes.json();
    assert.deepEqual(
      allBody.balls.map((b) => b.seq),
      [1, 2, 3]
    );

    const sinceRes = await fetch(`${baseUrl}/api/matches/${matchId}/balls?since=1`);
    assert.equal(sinceRes.status, 200);
    const sinceBody = await sinceRes.json();
    assert.deepEqual(
      sinceBody.balls.map((b) => b.seq),
      [2, 3]
    );

    const badSince = await fetch(`${baseUrl}/api/matches/${matchId}/balls?since=-1`);
    assert.equal(badSince.status, 400);

    const missingMatch = await fetch(`${baseUrl}/api/matches/nonexistent-match-xyz/balls?since=0`);
    assert.equal(missingMatch.status, 404);
  });

  it('POST /api/matches/:id/simulate enforces ADMIN RBAC and pauses/resumes match', async () => {
    const unauth = await fetch(`${baseUrl}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pause' }),
    });
    assert.equal(unauth.status, 401);

    const fan = await fetch(`${baseUrl}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ action: 'pause' }),
    });
    assert.equal(fan.status, 403);

    const pauseRes = await fetch(`${baseUrl}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: 'pause' }),
    });
    assert.equal(pauseRes.status, 200);
    assert.equal((await pauseRes.json()).match.status, 'PAUSED');

    const resumeRes = await fetch(`${baseUrl}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: 'resume' }),
    });
    assert.equal(resumeRes.status, 200);
    assert.equal((await resumeRes.json()).match.status, 'LIVE');

    const badAction = await fetch(`${baseUrl}/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: 'reset' }),
    });
    assert.equal(badAction.status, 400);
  });

  it('GET /api/matches/:id/scorecard returns detailed innings, batting, bowling, and 404 on unknown match', async () => {
    const res = await fetch(`${baseUrl}/api/matches/${matchId}/scorecard`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.match.id, matchId);
    assert.equal(data.innings.length, 1);
    assert.ok(Array.isArray(data.innings[0].batting));
    assert.ok(Array.isArray(data.innings[0].bowling));
    assert.ok(Array.isArray(data.innings[0].didNotBat));
    assert.ok(data.innings[0].batting.length >= 1);

    const missing = await fetch(`${baseUrl}/api/matches/nonexistent-match-xyz/scorecard`);
    assert.equal(missing.status, 404);
  });
});
