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

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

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
      title: `Fanout Test ${matchId}`,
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

describe('Phase 5 Integration: Multi-Instance Redis Fan-Out & 50-Client Benchmark', () => {
  let prisma;
  let instanceA;
  let instanceB;
  let outboxWorker;
  let wsUrlA;
  let wsUrlB;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchA = `fanout_a_${suffix}`;
  const matchB = `fanout_b_${suffix}`;

  before(async () => {
    prisma = await connectDatabase();
    await createMatch(prisma, matchA);
    await createMatch(prisma, matchB);

    const cfgA = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    const cfgB = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });

    instanceA = createServer(cfgA);
    instanceB = createServer(cfgB);
    const [addrA, addrB] = await Promise.all([instanceA.start(), instanceB.start()]);
    wsUrlA = `ws://127.0.0.1:${addrA.port}`;
    wsUrlB = `ws://127.0.0.1:${addrB.port}`;

    outboxWorker = await startOutboxWorker({
      lockKey: 76000000 + Math.floor(Math.random() * 100000),
      pollIntervalMs: 30,
      disconnectOnStop: false,
    });
  });

  after(async () => {
    if (outboxWorker) await outboxWorker.stop('test');
    await cleanupMatch(prisma, matchA);
    await cleanupMatch(prisma, matchB);
    await instanceA.shutdown('test');
    await instanceB.shutdown('test');
    await disconnectDatabase();
  });

  it('fans out deliveries across two instances and enforces match isolation', async () => {
    const clientA = await connectWs(`${wsUrlA}/ws?matchId=${matchA}&since=0`);
    const clientB = await connectWs(`${wsUrlB}/ws?matchId=${matchA}&since=0`);
    const isolatedClient = await connectWs(`${wsUrlB}/ws?matchId=${matchB}&since=0`);

    const receivedA = [];
    const receivedB = [];
    const receivedIsolated = [];

    clientA.on('message', (d) => receivedA.push(JSON.parse(d.toString())));
    clientB.on('message', (d) => receivedB.push(JSON.parse(d.toString())));
    isolatedClient.on('message', (d) => receivedIsolated.push(JSON.parse(d.toString())));

    await recordSimulatedDelivery(matchA, {
      deliveryOverride: {
        batterRuns: 6,
        extraRuns: 0,
        totalRuns: 6,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
    });

    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (receivedA.length >= 1 && receivedB.length >= 1) return resolve();
        if (Date.now() > deadline) return reject(new Error('Fanout timed out'));
        setTimeout(check, 25);
      };
      check();
    });

    assert.equal(receivedA[0].seq, 1);
    assert.equal(receivedB[0].seq, 1);
    assert.equal(receivedIsolated.length, 0);

    await Promise.all(
      [clientA, clientB, isolatedClient].map(
        (ws) =>
          new Promise((r) => {
            ws.once('close', r);
            ws.close();
          })
      )
    );
  });

  it('delivers committed balls to 50 concurrent WebSocket clients across 2 instances within 1s', async () => {
    const CLIENT_COUNT = 50;
    const BALL_COUNT = 4;
    const startSeq = 2; // seq 1 was created in previous test

    const clients = await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, i) => {
        const base = i < 25 ? wsUrlA : wsUrlB;
        return connectWs(`${base}/ws?matchId=${matchA}&since=1`);
      })
    );

    const perClientSeqs = clients.map(() => []);
    const latencies = [];
    const commitTimestamps = new Map();
    let duplicates = 0;
    let outOfOrder = 0;

    clients.forEach((ws, idx) => {
      ws.on('message', (raw) => {
        const receivedAt = Date.now();
        const msg = JSON.parse(raw.toString());
        const arr = perClientSeqs[idx];
        if (arr.includes(msg.seq)) {
          duplicates += 1;
          return;
        }
        if (arr.length > 0 && msg.seq <= arr[arr.length - 1]) {
          outOfOrder += 1;
        }
        arr.push(msg.seq);
        const committedAt = commitTimestamps.get(msg.seq);
        if (committedAt) {
          latencies.push(Math.max(0, receivedAt - committedAt));
        }
      });
    });

    for (let i = 0; i < BALL_COUNT; i += 1) {
      const seq = startSeq + i;
      commitTimestamps.set(seq, Date.now());
      await recordSimulatedDelivery(matchA, {
        deliveryOverride: {
          batterRuns: 1,
          extraRuns: 0,
          totalRuns: 1,
          extraType: null,
          isLegal: true,
          isWicket: false,
        },
      });
      await new Promise((r) => setTimeout(r, 80));
    }

    const expectedTotal = CLIENT_COUNT * BALL_COUNT;
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        const total = perClientSeqs.reduce((sum, arr) => sum + arr.length, 0);
        if (total >= expectedTotal) return resolve();
        if (Date.now() > deadline) {
          return reject(new Error(`Timed out: received ${total}/${expectedTotal} events`));
        }
        setTimeout(check, 25);
      };
      check();
    });

    const sortedLatencies = [...latencies].sort((a, b) => a - b);
    const maxLatency = sortedLatencies[sortedLatencies.length - 1] ?? 0;
    const p50 = percentile(sortedLatencies, 50);
    const p95 = percentile(sortedLatencies, 95);
    const p99 = percentile(sortedLatencies, 99);
    const receivedTotal = perClientSeqs.reduce((sum, arr) => sum + arr.length, 0);

    console.log(
      `[50-CLIENT BENCHMARK] clients=${CLIENT_COUNT}, expected=${expectedTotal}, received=${receivedTotal}, missing=${expectedTotal - receivedTotal}, duplicates=${duplicates}, outOfOrder=${outOfOrder}, p50=${p50}ms, p95=${p95}ms, p99=${p99}ms, max=${maxLatency}ms`
    );

    assert.equal(receivedTotal, expectedTotal);
    assert.equal(duplicates, 0);
    assert.equal(outOfOrder, 0);
    assert.ok(maxLatency < 1000, `Expected max latency < 1000ms, got ${maxLatency}ms`);

    await Promise.all(
      clients.map(
        (ws) =>
          new Promise((r) => {
            ws.once('close', r);
            ws.close();
          })
      )
    );
  });
});
