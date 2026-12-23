import { getPrismaClient } from '../config/prisma.js';

export async function requeueStaleProcessingEvents(staleBefore) {
  const prisma = getPrismaClient();
  const result = await prisma.outboxEvent.updateMany({
    where: {
      status: 'PROCESSING',
      claimedAt: { lt: staleBefore },
    },
    data: {
      status: 'PENDING',
      claimedAt: null,
    },
  });
  return result.count;
}

export async function claimPendingEventsBatch(limit = 50) {
  const prisma = getPrismaClient();
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    // Select candidate PENDING events whose predecessors for the same aggregate are not PENDING/PROCESSING
    const candidates = await tx.$queryRaw`
      SELECT o.id
      FROM "OutboxEvent" o
      WHERE o.status = 'PENDING'
        AND o."availableAt" <= ${now}
        AND NOT EXISTS (
          SELECT 1
          FROM "OutboxEvent" prev
          WHERE prev."aggregateType" = o."aggregateType"
            AND prev."aggregateId" = o."aggregateId"
            AND prev.status IN ('PENDING', 'PROCESSING')
            AND prev."aggregateSeq" IS NOT NULL
            AND o."aggregateSeq" IS NOT NULL
            AND prev."aggregateSeq" < o."aggregateSeq"
        )
      ORDER BY o."aggregateId" ASC, o."aggregateSeq" ASC NULLS LAST, o."createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    `;

    if (candidates.length === 0) {
      return [];
    }

    const ids = candidates.map((row) => row.id);
    await tx.outboxEvent.updateMany({
      where: { id: { in: ids } },
      data: {
        status: 'PROCESSING',
        claimedAt: now,
        attempts: { increment: 1 },
      },
    });

    return tx.outboxEvent.findMany({
      where: { id: { in: ids } },
      orderBy: [
        { aggregateId: 'asc' },
        { aggregateSeq: 'asc' },
        { createdAt: 'asc' },
      ],
    });
  });
}

export function markOutboxPublished(id) {
  const prisma = getPrismaClient();
  return prisma.outboxEvent.update({
    where: { id },
    data: {
      status: 'PUBLISHED',
      publishedAt: new Date(),
      lastErrorCode: null,
    },
  });
}

export function markOutboxRetryOrFailed(
  id,
  { attempts, maxAttempts, errorCode, retryDelayMs }
) {
  const prisma = getPrismaClient();
  const isTerminal = attempts >= maxAttempts;

  return prisma.outboxEvent.update({
    where: { id },
    data: {
      status: isTerminal ? 'FAILED' : 'PENDING',
      availableAt: isTerminal ? undefined : new Date(Date.now() + retryDelayMs),
      claimedAt: null,
      lastErrorCode: String(errorCode || 'PUBLISH_ERROR').slice(0, 64),
    },
  });
}

export async function getOutboxMetrics() {
  const prisma = getPrismaClient();
  const rows = await prisma.outboxEvent.groupBy({
    by: ['status'],
    _count: { _all: true },
  });

  const metrics = {
    PENDING: 0,
    PROCESSING: 0,
    PUBLISHED: 0,
    FAILED: 0,
  };

  for (const row of rows) {
    metrics[row.status] = row._count._all;
  }

  return metrics;
}
