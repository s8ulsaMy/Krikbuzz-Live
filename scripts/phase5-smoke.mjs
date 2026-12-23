import assert from 'node:assert/strict';
import WebSocket from '../node_modules/ws/index.js';
import { parseEnv } from '../server/src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../server/src/config/prisma.js';
import { createServer } from '../server/src/server.js';
import { recordSimulatedDelivery } from '../server/src/services/ball.service.js';
import { startOutboxWorker } from '../server/src/workers/outbox.worker.js';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

async function main() {
  const prisma = await connectDatabase();
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `smoke_p5_${suffix}`;
  let serverA = null;
  let serverB = null;
  let outbox = null;

  try {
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
        title: `Phase 5 Smoke ${suffix}`,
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

    const cfg = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });

    serverA = createServer(cfg);
    serverB = createServer(cfg);
    const [a, b] = await Promise.all([serverA.start(), serverB.start()]);

    outbox = await startOutboxWorker({
      lockKey: 78000000 + Math.floor(Math.random() * 100000),
      pollIntervalMs: 30,
      disconnectOnStop: false,
    });

    const wsA = await connectWs(`ws://127.0.0.1:${a.port}/ws?matchId=${matchId}&since=0`);
    const wsB = await connectWs(`ws://127.0.0.1:${b.port}/ws?matchId=${matchId}&since=0`);

    const msgsA = [];
    const msgsB = [];
    wsA.on('message', (d) => msgsA.push(JSON.parse(d.toString())));
    wsB.on('message', (d) => msgsB.push(JSON.parse(d.toString())));

    await recordSimulatedDelivery(matchId);
    await recordSimulatedDelivery(matchId);

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (msgsA.length === 2 && msgsB.length === 2) return resolve();
        if (Date.now() > deadline) return reject(new Error('Phase 5 smoke timed out'));
        setTimeout(check, 25);
      };
      check();
    });

    assert.deepEqual(msgsA.map((m) => m.seq), [1, 2]);
    assert.deepEqual(msgsB.map((m) => m.seq), [1, 2]);
    console.log('[PASS] Phase 5 multi-instance outbox -> Redis -> WebSocket fan-out verified');

    await Promise.all(
      [wsA, wsB].map(
        (ws) =>
          new Promise((r) => {
            ws.once('close', r);
            ws.close();
          })
      )
    );
  } finally {
    if (outbox) await outbox.stop('smoke-complete');
    await prisma.commentary.deleteMany({ where: { ball: { matchId } } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: matchId } });
    await prisma.ball.deleteMany({ where: { matchId } });
    await prisma.matchOver.deleteMany({ where: { matchId } });
    await prisma.innings.deleteMany({ where: { matchId } });
    await prisma.match.deleteMany({ where: { id: matchId } });
    if (serverA) await serverA.shutdown('smoke-complete');
    if (serverB) await serverB.shutdown('smoke-complete');
    await disconnectDatabase();
  }
}

await main();
