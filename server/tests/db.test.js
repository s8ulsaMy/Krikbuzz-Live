import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
  getPrismaClient,
} from '../src/config/prisma.js';

describe('PostgreSQL & Prisma integration', () => {
  let prisma;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const cleanup = {
    commentaryIds: [],
    ballIds: [],
    predictionIds: [],
    outboxIds: [],
    overIds: [],
    inningsIds: [],
    matchIds: [],
    playerIds: [],
    teamIds: [],
    userIds: [],
  };

  let demoInnings;
  let demoOver;

  before(async () => {
    prisma = await connectDatabase();
    demoInnings = await prisma.innings.findUniqueOrThrow({
      where: { matchId_inningsNumber: { matchId: 'demo', inningsNumber: 1 } },
    });
    demoOver = await prisma.matchOver.findUniqueOrThrow({
      where: { inningsId_overNumber: { inningsId: demoInnings.id, overNumber: 1 } },
    });
  });

  after(async () => {
    if (prisma) {
      if (cleanup.commentaryIds.length) {
        await prisma.commentary.deleteMany({ where: { id: { in: cleanup.commentaryIds } } });
      }
      if (cleanup.ballIds.length) {
        await prisma.ball.deleteMany({ where: { id: { in: cleanup.ballIds } } });
      }
      if (cleanup.predictionIds.length) {
        await prisma.prediction.deleteMany({ where: { id: { in: cleanup.predictionIds } } });
      }
      if (cleanup.outboxIds.length) {
        await prisma.outboxEvent.deleteMany({ where: { id: { in: cleanup.outboxIds } } });
      }
      if (cleanup.overIds.length) {
        await prisma.matchOver.deleteMany({ where: { id: { in: cleanup.overIds } } });
      }
      if (cleanup.inningsIds.length) {
        await prisma.innings.deleteMany({ where: { id: { in: cleanup.inningsIds } } });
      }
      if (cleanup.matchIds.length) {
        await prisma.match.deleteMany({ where: { id: { in: cleanup.matchIds } } });
      }
      if (cleanup.playerIds.length) {
        await prisma.player.deleteMany({ where: { id: { in: cleanup.playerIds } } });
      }
      if (cleanup.teamIds.length) {
        await prisma.team.deleteMany({ where: { id: { in: cleanup.teamIds } } });
      }
      if (cleanup.userIds.length) {
        await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } });
      }
    }
    await disconnectDatabase();
  });

  it('uses a single reusable PrismaClient instance and executes SELECT 1', async () => {
    assert.strictEqual(getPrismaClient(), prisma);
    const health = await checkDatabaseHealth();
    assert.deepEqual(health, { status: 'ok' });
  });

  it('enforces unique User.email constraint', async () => {
    const email = `db-test-${suffix}@example.com`;
    const user = await prisma.user.create({
      data: { name: 'Test Fan', email, passwordHash: 'hash', role: 'FAN' },
    });
    cleanup.userIds.push(user.id);

    await assert.rejects(
      () =>
        prisma.user.create({
          data: { name: 'Duplicate Fan', email, passwordHash: 'hash', role: 'FAN' },
        }),
      (err) => err.code === 'P2002'
    );
  });

  it('enforces unique Player (teamId, battingOrder) constraint', async () => {
    const team = await prisma.team.create({
      data: { name: `Test Team ${suffix}`, shortName: 'TST', code: `TST_${suffix}` },
    });
    cleanup.teamIds.push(team.id);

    const p1 = await prisma.player.create({
      data: { name: 'Batter 1', teamId: team.id, battingOrder: 1, role: 'BATTER' },
    });
    cleanup.playerIds.push(p1.id);

    await assert.rejects(
      () =>
        prisma.player.create({
          data: { name: 'Batter 1 Dup', teamId: team.id, battingOrder: 1, role: 'BATTER' },
        }),
      (err) => err.code === 'P2002'
    );
  });

  it('enforces unique Innings (matchId, inningsNumber) and MatchOver (inningsId, overNumber)', async () => {
    const t1 = await prisma.team.create({
      data: { name: `Home ${suffix}`, shortName: 'HM', code: `HM_${suffix}` },
    });
    const t2 = await prisma.team.create({
      data: { name: `Away ${suffix}`, shortName: 'AW', code: `AW_${suffix}` },
    });
    cleanup.teamIds.push(t1.id, t2.id);

    const match = await prisma.match.create({
      data: {
        title: `Constraint Match ${suffix}`,
        homeTeamId: t1.id,
        awayTeamId: t2.id,
        status: 'SCHEDULED',
      },
    });
    cleanup.matchIds.push(match.id);

    const innings = await prisma.innings.create({
      data: {
        matchId: match.id,
        inningsNumber: 1,
        battingTeamId: t1.id,
        bowlingTeamId: t2.id,
      },
    });
    cleanup.inningsIds.push(innings.id);

    await assert.rejects(
      () =>
        prisma.innings.create({
          data: {
            matchId: match.id,
            inningsNumber: 1,
            battingTeamId: t1.id,
            bowlingTeamId: t2.id,
          },
        }),
      (err) => err.code === 'P2002'
    );

    const over = await prisma.matchOver.create({
      data: { matchId: match.id, inningsId: innings.id, overNumber: 1, status: 'OPEN' },
    });
    cleanup.overIds.push(over.id);

    await assert.rejects(
      () =>
        prisma.matchOver.create({
          data: { matchId: match.id, inningsId: innings.id, overNumber: 1, status: 'OPEN' },
        }),
      (err) => err.code === 'P2002'
    );
  });

  it('enforces unique Ball (matchId, seq) and Commentary.ballId', async () => {
    const seq = 900000 + Math.floor(Math.random() * 90000);
    const ball = await prisma.ball.create({
      data: {
        matchId: 'demo',
        inningsId: demoInnings.id,
        overId: demoOver.id,
        seq,
        overNumber: 1,
        deliveryNumber: 1,
        legalBallNumber: 1,
        strikerId: demoInnings.strikerId,
        nonStrikerId: demoInnings.nonStrikerId,
        bowlerId: demoInnings.currentBowlerId,
        batterRuns: 1,
        extraRuns: 0,
        totalRuns: 1,
        isLegal: true,
        isWicket: false,
      },
    });
    cleanup.ballIds.push(ball.id);

    await assert.rejects(
      () =>
        prisma.ball.create({
          data: {
            matchId: 'demo',
            inningsId: demoInnings.id,
            overId: demoOver.id,
            seq,
            overNumber: 1,
            deliveryNumber: 2,
            legalBallNumber: 2,
            strikerId: demoInnings.strikerId,
            nonStrikerId: demoInnings.nonStrikerId,
            bowlerId: demoInnings.currentBowlerId,
            batterRuns: 0,
            extraRuns: 0,
            totalRuns: 0,
            isLegal: true,
            isWicket: false,
          },
        }),
      (err) => err.code === 'P2002'
    );

    const comm = await prisma.commentary.create({
      data: { ballId: ball.id, status: 'PENDING' },
    });
    cleanup.commentaryIds.push(comm.id);

    await assert.rejects(
      () => prisma.commentary.create({ data: { ballId: ball.id, status: 'PENDING' } }),
      (err) => err.code === 'P2002'
    );
  });

  it('enforces unique Prediction (userId, overId) and OutboxEvent.eventKey', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Pred Fan',
        email: `pred-${suffix}@example.com`,
        passwordHash: 'hash',
        role: 'FAN',
      },
    });
    cleanup.userIds.push(user.id);

    const pred = await prisma.prediction.create({
      data: { userId: user.id, overId: demoOver.id, bucket: 'ZERO_TO_FIVE', points: 10 },
    });
    cleanup.predictionIds.push(pred.id);

    await assert.rejects(
      () =>
        prisma.prediction.create({
          data: { userId: user.id, overId: demoOver.id, bucket: 'SIX_TO_TEN' },
        }),
      (err) => err.code === 'P2002'
    );

    const eventKey = `evt_${suffix}`;
    const evt = await prisma.outboxEvent.create({
      data: {
        eventKey,
        aggregateType: 'Match',
        aggregateId: 'demo',
        eventType: 'ball.recorded',
        payload: { seq: 1 },
      },
    });
    cleanup.outboxIds.push(evt.id);

    await assert.rejects(
      () =>
        prisma.outboxEvent.create({
          data: {
            eventKey,
            aggregateType: 'Match',
            aggregateId: 'demo',
            eventType: 'ball.recorded',
            payload: { seq: 1 },
          },
        }),
      (err) => err.code === 'P2002'
    );
  });

  it('enforces PostgreSQL CHECK constraints for domain invariants', async () => {
    const t1 = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
    const t2 = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });
    const match = await prisma.match.create({
      data: { title: `Check Match ${suffix}`, homeTeamId: t1.id, awayTeamId: t2.id },
    });
    cleanup.matchIds.push(match.id);

    // Negative runs rejected
    await assert.rejects(() =>
      prisma.innings.create({
        data: {
          matchId: match.id,
          inningsNumber: 1,
          battingTeamId: t1.id,
          bowlingTeamId: t2.id,
          runs: -1,
        },
      })
    );

    // Wickets > 10 rejected
    await assert.rejects(() =>
      prisma.innings.create({
        data: {
          matchId: match.id,
          inningsNumber: 1,
          battingTeamId: t1.id,
          bowlingTeamId: t2.id,
          wickets: 11,
        },
      })
    );

    const innings = await prisma.innings.create({
      data: {
        matchId: match.id,
        inningsNumber: 1,
        battingTeamId: t1.id,
        bowlingTeamId: t2.id,
      },
    });
    cleanup.inningsIds.push(innings.id);

    // MatchOver legalBalls > 6 rejected
    await assert.rejects(() =>
      prisma.matchOver.create({
        data: {
          matchId: match.id,
          inningsId: innings.id,
          overNumber: 1,
          legalBalls: 7,
        },
      })
    );

    const over = await prisma.matchOver.create({
      data: { matchId: match.id, inningsId: innings.id, overNumber: 1 },
    });
    cleanup.overIds.push(over.id);

    // Illegal delivery with legalBallNumber set rejected
    await assert.rejects(() =>
      prisma.ball.create({
        data: {
          matchId: match.id,
          inningsId: innings.id,
          overId: over.id,
          seq: 1,
          overNumber: 1,
          deliveryNumber: 1,
          legalBallNumber: 1,
          strikerId: demoInnings.strikerId,
          nonStrikerId: demoInnings.nonStrikerId,
          bowlerId: demoInnings.currentBowlerId,
          extraType: 'WIDE',
          extraRuns: 1,
          totalRuns: 1,
          isLegal: false,
        },
      })
    );

    // Ball totalRuns != batterRuns + extraRuns rejected
    await assert.rejects(() =>
      prisma.ball.create({
        data: {
          matchId: match.id,
          inningsId: innings.id,
          overId: over.id,
          seq: 2,
          overNumber: 1,
          deliveryNumber: 1,
          legalBallNumber: 1,
          strikerId: demoInnings.strikerId,
          nonStrikerId: demoInnings.nonStrikerId,
          bowlerId: demoInnings.currentBowlerId,
          batterRuns: 4,
          extraRuns: 0,
          totalRuns: 6,
          isLegal: true,
        },
      })
    );

    // Prediction points restricted to 0, 3, 10
    const user = await prisma.user.create({
      data: {
        name: 'Points Fan',
        email: `pts-${suffix}@example.com`,
        passwordHash: 'hash',
        role: 'FAN',
      },
    });
    cleanup.userIds.push(user.id);

    await assert.rejects(() =>
      prisma.prediction.create({
        data: { userId: user.id, overId: over.id, bucket: 'ZERO_TO_FIVE', points: 5 },
      })
    );
  });

  it('rolls back failed transactions atomically', async () => {
    const email = `db-rollback-${suffix}@example.com`;
    await assert.rejects(() =>
      prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: { name: 'Rollback Fan', email, passwordHash: 'hash', role: 'FAN' },
        });
        throw new Error('force rollback');
      })
    );

    const found = await prisma.user.findUnique({ where: { email } });
    assert.equal(found, null);
  });
});
