import crypto from 'node:crypto';
import { getPrismaClient } from '../../config/prisma.js';

export async function requeueStaleCommentary(staleBefore) {
  const prisma = getPrismaClient();
  const result = await prisma.commentary.updateMany({
    where: {
      status: 'PROCESSING',
      claimedAt: { lt: staleBefore },
    },
    data: {
      status: 'PENDING',
      claimedAt: null,
      claimToken: null,
    },
  });
  return result.count;
}

export async function claimPendingCommentaryBatch({ limit = 2, matchId = null } = {}) {
  const prisma = getPrismaClient();
  const now = new Date();
  const claimToken = crypto.randomUUID();

  return prisma.$transaction(async (tx) => {
    const candidates = matchId
      ? await tx.$queryRaw`
          SELECT c.id
          FROM "Commentary" c
          INNER JOIN "Ball" b ON b.id = c."ballId"
          WHERE c.status = 'PENDING'
            AND c."availableAt" <= ${now}
            AND b."matchId" = ${matchId}
          ORDER BY c."createdAt" ASC
          LIMIT ${limit}
          FOR UPDATE OF c SKIP LOCKED
        `
      : await tx.$queryRaw`
          SELECT c.id
          FROM "Commentary" c
          WHERE c.status = 'PENDING'
            AND c."availableAt" <= ${now}
          ORDER BY c."createdAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        `;

    if (candidates.length === 0) {
      return [];
    }

    const ids = candidates.map((row) => row.id);
    await tx.commentary.updateMany({
      where: { id: { in: ids } },
      data: {
        status: 'PROCESSING',
        claimedAt: now,
        claimToken,
        attempts: { increment: 1 },
      },
    });

    return tx.commentary.findMany({
      where: {
        id: { in: ids },
        claimToken,
      },
      include: {
        ball: {
          select: {
            id: true,
            matchId: true,
            seq: true,
            overNumber: true,
            deliveryNumber: true,
            batterRuns: true,
            extraRuns: true,
            totalRuns: true,
            extraType: true,
            isLegal: true,
            isWicket: true,
            wicketType: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  });
}

export async function saveGeneratedCommentary({
  commentaryId,
  claimToken,
  text,
  provider,
  model,
}) {
  const prisma = getPrismaClient();
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.commentary.findUnique({
      where: { id: commentaryId },
      include: {
        ball: {
          select: { id: true, matchId: true, seq: true },
        },
      },
    });

    if (!existing || existing.status !== 'PROCESSING' || existing.claimToken !== claimToken) {
      return { saved: false, reason: 'CLAIM_LOST' };
    }

    const updated = await tx.commentary.update({
      where: { id: commentaryId },
      data: {
        status: 'GENERATED',
        text,
        provider,
        model,
        generatedAt: now,
        claimedAt: null,
        claimToken: null,
        lastErrorCode: null,
      },
    });

    await tx.outboxEvent.upsert({
      where: {
        eventKey: `commentary:${existing.ball.matchId}:${existing.ball.seq}:generated`,
      },
      update: {},
      create: {
        eventKey: `commentary:${existing.ball.matchId}:${existing.ball.seq}:generated`,
        aggregateType: 'MATCH_COMMENTARY',
        aggregateId: existing.ball.matchId,
        aggregateSeq: existing.ball.seq,
        eventType: 'commentary.generated',
        status: 'PENDING',
        payload: {
          matchId: existing.ball.matchId,
          ballId: existing.ball.id,
          ballSeq: existing.ball.seq,
          commentaryId: updated.id,
          generatedAt: now.toISOString(),
        },
      },
    });

    return { saved: true, commentary: updated };
  });
}

export async function markCommentaryRetryOrFailed({
  commentaryId,
  claimToken,
  attempts,
  maxAttempts,
  errorCode,
  retryDelayMs,
  permanent = false,
}) {
  const prisma = getPrismaClient();
  const isTerminal = permanent || attempts >= maxAttempts;

  const result = await prisma.commentary.updateMany({
    where: {
      id: commentaryId,
      status: 'PROCESSING',
      claimToken,
    },
    data: {
      status: isTerminal ? 'FAILED' : 'PENDING',
      availableAt: isTerminal ? undefined : new Date(Date.now() + retryDelayMs),
      claimedAt: null,
      claimToken: null,
      lastErrorCode: String(errorCode || 'AI_ERROR').slice(0, 64),
    },
  });

  return result.count > 0;
}

export async function getCommentaryHistorySince(matchId, since = 0) {
  const prisma = getPrismaClient();
  const rows = await prisma.commentary.findMany({
    where: {
      ball: {
        matchId,
        seq: { gt: since },
      },
    },
    orderBy: {
      ball: { seq: 'asc' },
    },
    select: {
      id: true,
      ballId: true,
      status: true,
      text: true,
      generatedAt: true,
      ball: {
        select: {
          seq: true,
        },
      },
    },
  });

  return rows.map((row) => ({
    ballId: row.ballId,
    seq: row.ball.seq,
    status: row.status,
    text: row.status === 'GENERATED' ? row.text : null,
    generatedAt: row.generatedAt ? row.generatedAt.toISOString() : null,
  }));
}

export async function fetchCommentaryAfterSeq(matchId, afterSeq, limit = 100) {
  const prisma = getPrismaClient();
  return prisma.commentary.findMany({
    where: {
      status: 'GENERATED',
      ball: {
        matchId,
        seq: { gt: afterSeq },
      },
    },
    orderBy: {
      ball: { seq: 'asc' },
    },
    take: limit,
    select: {
      id: true,
      ballId: true,
      text: true,
      generatedAt: true,
      ball: {
        select: {
          matchId: true,
          seq: true,
        },
      },
    },
  });
}

export async function getCommentaryMetrics() {
  const prisma = getPrismaClient();
  const rows = await prisma.commentary.groupBy({
    by: ['status'],
    _count: { _all: true },
  });

  const metrics = { PENDING: 0, PROCESSING: 0, GENERATED: 0, FAILED: 0 };
  for (const row of rows) {
    metrics[row.status] = row._count._all;
  }
  return metrics;
}
