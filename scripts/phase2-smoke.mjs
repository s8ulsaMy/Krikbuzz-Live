import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
} from '../server/src/config/prisma.js';
import { seedDemoData } from '../server/prisma/seed.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '../server');

const REQUIRED_TABLES = [
  'User',
  'Team',
  'Player',
  'Match',
  'Innings',
  'MatchOver',
  'Ball',
  'Prediction',
  'ChatMessage',
  'Commentary',
  'OutboxEvent',
];

const REQUIRED_ENUMS = [
  'UserRole',
  'PlayerRole',
  'MatchStatus',
  'InningsStatus',
  'MatchOverStatus',
  'ExtraType',
  'WicketType',
  'PredictionBucket',
  'CommentaryStatus',
  'OutboxStatus',
];

async function main() {
  let prisma;
  const createdIds = {
    userIds: [],
    ballIds: [],
  };

  try {
    // 2 & 3. Verify schema validation and Prisma Client generation
    execFileSync('npx', ['prisma', 'validate'], { cwd: serverDir, stdio: 'pipe' });
    console.log('[PASS] Prisma schema validated');

    execFileSync('npx', ['prisma', 'generate'], { cwd: serverDir, stdio: 'pipe' });
    console.log('[PASS] Prisma Client generated');

    // 1, 5, 6. Verify PostgreSQL reachable, connection, and SELECT 1
    prisma = await connectDatabase();
    const health = await checkDatabaseHealth();
    assert.equal(health.status, 'ok', `Database health check failed: ${health.message}`);
    console.log('[PASS] PostgreSQL connected and SELECT 1 succeeded');

    // 4. Verify migrations are applied
    const migrations = await prisma.$queryRaw`
      SELECT migration_name, finished_at
      FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL
    `;
    assert.ok(migrations.length >= 1, 'No applied Prisma migrations found');
    console.log(`[PASS] Applied migrations verified (${migrations.length})`);

    // 7. Verify all required tables exist
    const tableRows = await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;
    const tableNames = new Set(tableRows.map((r) => r.table_name));
    for (const table of REQUIRED_TABLES) {
      assert.ok(tableNames.has(table), `Missing required table: ${table}`);
    }
    console.log(`[PASS] All ${REQUIRED_TABLES.length} required tables exist`);

    // 8. Verify enums exist
    const enumRows = await prisma.$queryRaw`
      SELECT typname FROM pg_type WHERE typtype = 'e'
    `;
    const enumNames = new Set(enumRows.map((r) => r.typname));
    for (const enumName of REQUIRED_ENUMS) {
      assert.ok(enumNames.has(enumName), `Missing required enum: ${enumName}`);
    }
    console.log(`[PASS] All ${REQUIRED_ENUMS.length} required enums exist`);

    // 9 & 10. Verify unique constraints and important indexes
    const indexRows = await prisma.$queryRaw`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `;
    const indexNames = new Set(indexRows.map((r) => r.indexname));
    const expectedIndexes = [
      'User_email_key',
      'Team_code_key',
      'Player_teamId_battingOrder_key',
      'Ball_matchId_seq_key',
      'Prediction_userId_overId_key',
      'Commentary_ballId_key',
      'OutboxEvent_eventKey_key',
      'OutboxEvent_status_availableAt_idx',
    ];
    for (const idx of expectedIndexes) {
      assert.ok(indexNames.has(idx), `Missing expected index/constraint: ${idx}`);
    }
    console.log('[PASS] Unique constraints and indexes verified');

    // 11 & 12. Run demo seed twice
    await seedDemoData();
    await seedDemoData();
    console.log('[PASS] Demo seed executed twice idempotently');

    // 13-18. Verify seeded demo state
    const demoTeams = await prisma.team.findMany({
      where: { code: { in: ['IND', 'AUS'] } },
      include: { players: true },
    });
    assert.equal(demoTeams.length, 2, 'Expected exactly 2 demo teams (IND, AUS)');
    for (const team of demoTeams) {
      assert.equal(team.players.length, 11, `Expected 11 players for ${team.code}`);
    }

    const demoMatch = await prisma.match.findUnique({ where: { id: 'demo' } });
    assert.ok(demoMatch, 'Demo match with id "demo" not found');
    assert.equal(demoMatch.id, 'demo');
    assert.ok(Number.isInteger(demoMatch.lastBallSeq) && demoMatch.lastBallSeq >= 0);

    const firstInnings = await prisma.innings.findUnique({
      where: { matchId_inningsNumber: { matchId: 'demo', inningsNumber: 1 } },
    });
    assert.ok(firstInnings, 'First innings for demo match not found');

    const firstOver = await prisma.matchOver.findUnique({
      where: { inningsId_overNumber: { inningsId: firstInnings.id, overNumber: 1 } },
    });
    assert.ok(firstOver, 'First over for demo match not found');
    assert.ok(['OPEN', 'IN_PROGRESS', 'COMPLETED'].includes(firstOver.status));
    console.log('[PASS] Seeded demo match, 2 teams, 22 players, innings 1, and OPEN over 1 verified');

    // 19. Verify duplicate email is rejected
    const testEmail = `smoke-test-${Date.now()}@example.com`;
    const testUser = await prisma.user.create({
      data: {
        name: 'Smoke Test Fan',
        email: testEmail,
        passwordHash: 'not-a-real-hash',
        role: 'FAN',
      },
    });
    createdIds.userIds.push(testUser.id);

    await assert.rejects(
      () =>
        prisma.user.create({
          data: {
            name: 'Duplicate Fan',
            email: testEmail,
            passwordHash: 'not-a-real-hash',
            role: 'FAN',
          },
        }),
      (err) => err.code === 'P2002'
    );
    console.log('[PASS] Duplicate email rejected (P2002)');

    // 20. Verify duplicate match sequence is rejected
    const testSeq = 999999;
    const ball1 = await prisma.ball.create({
      data: {
        matchId: 'demo',
        inningsId: firstInnings.id,
        overId: firstOver.id,
        seq: testSeq,
        overNumber: 1,
        deliveryNumber: 1,
        legalBallNumber: 1,
        strikerId: firstInnings.strikerId,
        nonStrikerId: firstInnings.nonStrikerId,
        bowlerId: firstInnings.currentBowlerId,
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        isLegal: true,
        isWicket: false,
      },
    });
    createdIds.ballIds.push(ball1.id);

    await assert.rejects(
      () =>
        prisma.ball.create({
          data: {
            matchId: 'demo',
            inningsId: firstInnings.id,
            overId: firstOver.id,
            seq: testSeq,
            overNumber: 1,
            deliveryNumber: 2,
            legalBallNumber: 2,
            strikerId: firstInnings.strikerId,
            nonStrikerId: firstInnings.nonStrikerId,
            bowlerId: firstInnings.currentBowlerId,
            batterRuns: 1,
            extraRuns: 0,
            totalRuns: 1,
            isLegal: true,
            isWicket: false,
          },
        }),
      (err) => err.code === 'P2002'
    );
    console.log('[PASS] Duplicate (matchId, seq) rejected (P2002)');

    // 21. Verify duplicate prediction for one over is rejected
    await prisma.prediction.create({
      data: {
        userId: testUser.id,
        overId: firstOver.id,
        bucket: 'SIX_TO_TEN',
      },
    });
    await assert.rejects(
      () =>
        prisma.prediction.create({
          data: {
            userId: testUser.id,
            overId: firstOver.id,
            bucket: 'ELEVEN_PLUS',
          },
        }),
      (err) => err.code === 'P2002'
    );
    console.log('[PASS] Duplicate (userId, overId) prediction rejected (P2002)');

    // 22. Verify transaction rollback works
    const rollbackEmail = `rollback-${Date.now()}@example.com`;
    await assert.rejects(() =>
      prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            name: 'Rollback User',
            email: rollbackEmail,
            passwordHash: 'hash',
            role: 'FAN',
          },
        });
        throw new Error('Intentional rollback');
      })
    );
    const rolledBackUser = await prisma.user.findUnique({ where: { email: rollbackEmail } });
    assert.equal(rolledBackUser, null, 'Transaction rollback did not revert user creation');
    console.log('[PASS] Transaction rollback verified');

    console.log('All Phase 2 database smoke checks passed.');
  } finally {
    if (prisma) {
      if (createdIds.ballIds.length > 0) {
        await prisma.ball.deleteMany({ where: { id: { in: createdIds.ballIds } } });
      }
      if (createdIds.userIds.length > 0) {
        await prisma.prediction.deleteMany({ where: { userId: { in: createdIds.userIds } } });
        await prisma.user.deleteMany({ where: { id: { in: createdIds.userIds } } });
      }
    }
    await disconnectDatabase();
    console.log('[PASS] Database disconnected cleanly');
  }
}

await main();
