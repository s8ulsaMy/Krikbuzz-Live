import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
} from '../src/config/prisma.js';

describe('PostgreSQL & Prisma integration', () => {
  let prisma;
  const createdUserIds = [];

  before(async () => {
    prisma = await connectDatabase();
  });

  after(async () => {
    if (prisma && createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await disconnectDatabase();
  });

  it('executes SELECT 1 health check', async () => {
    const health = await checkDatabaseHealth();
    assert.deepEqual(health, { status: 'ok' });
  });

  it('enforces unique User.email constraint', async () => {
    const email = `db-test-${Date.now()}@example.com`;
    const user = await prisma.user.create({
      data: {
        name: 'Test Fan',
        email,
        passwordHash: 'hash',
        role: 'FAN',
      },
    });
    createdUserIds.push(user.id);

    await assert.rejects(
      () =>
        prisma.user.create({
          data: {
            name: 'Duplicate Fan',
            email,
            passwordHash: 'hash',
            role: 'FAN',
          },
        }),
      (err) => err.code === 'P2002'
    );
  });

  it('rolls back failed transactions atomically', async () => {
    const email = `db-rollback-${Date.now()}@example.com`;
    await assert.rejects(() =>
      prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            name: 'Rollback Fan',
            email,
            passwordHash: 'hash',
            role: 'FAN',
          },
        });
        throw new Error('force rollback');
      })
    );

    const found = await prisma.user.findUnique({ where: { email } });
    assert.equal(found, null);
  });
});
