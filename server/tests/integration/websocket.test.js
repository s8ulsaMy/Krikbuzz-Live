import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('unexpected-response', (_req, res) => {
      const err = new Error(`HTTP ${res.statusCode}`);
      err.statusCode = res.statusCode;
      reject(err);
    });
    ws.once('error', reject);
  });
}

describe('Phase 5 Integration: WebSocket Contract, Heartbeat & Backpressure', () => {
  let prisma;
  let serverInstance;
  let wsBaseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `ws_contract_${suffix}`;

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
        title: `WS Contract ${suffix}`,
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

    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
      WS_HEARTBEAT_INTERVAL_MS: '1000',
    });
    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    wsBaseUrl = `ws://127.0.0.1:${port}`;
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

  it('rejects missing match (404) and since > lastBallSeq (400)', async () => {
    await assert.rejects(
      () => connectWs(`${wsBaseUrl}/ws?matchId=missing-match-999&since=0`),
      (err) => err.statusCode === 404
    );

    await assert.rejects(
      () => connectWs(`${wsBaseUrl}/ws?matchId=${matchId}&since=99`),
      (err) => err.statusCode === 400
    );
  });

  it('delivers ball JSON matching exact contract on connect', async () => {
    const ws = await connectWs(`${wsBaseUrl}/ws?matchId=${matchId}&since=0`);
    const msg = await new Promise((resolve) => {
      ws.once('message', (data) => resolve(JSON.parse(data.toString())));
    });

    assert.equal(msg.type, 'ball');
    assert.equal(msg.seq, 1);
    assert.equal(msg.matchId, matchId);
    assert.equal(msg.innings, 1);
    assert.equal(msg.over, 1);
    assert.equal(msg.delivery, 1);
    assert.equal(msg.batterRuns, 4);
    assert.equal(msg.totalRuns, 4);
    assert.equal(msg.isLegal, true);
    assert.equal(msg.isWicket, false);

    await new Promise((resolve) => {
      ws.once('close', resolve);
      ws.close();
    });
  });

  it('closes slow consumer with 1013 when bufferedAmount exceeds limit', async () => {
    const conn = {
      matchId,
      lastSentSeq: 0,
      ws: {
        readyState: WebSocket.OPEN,
        bufferedAmount: 2 * 1024 * 1024,
        closedWith: null,
        close(code, reason) {
          this.closedWith = { code, reason };
        },
        send() {
          throw new Error('Should not send when over buffer limit');
        },
      },
    };

    const sent = serverInstance.wsManager.connectionManager.sendSerialized(conn, '{"type":"ball"}');
    assert.equal(sent, false);
    assert.equal(conn.ws.closedWith.code, 1013);
  });
});
