import { getPrismaClient } from '../config/prisma.js';
import { findMatchById } from '../repositories/match.repository.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import { BUCKET_TO_PRISMA, PRISMA_TO_BUCKET } from './prediction.constants.js';
import { classifyRunsBucket, scorePrediction } from './prediction.engine.js';
import { calculateOverRuns, getLeaderboardByMatch } from './prediction.repository.js';

export function formatPredictionResponse(prediction, { matchId, innings, over }) {
  return {
    id: prediction.id,
    matchId,
    innings,
    over,
    bucket: PRISMA_TO_BUCKET[prediction.bucket],
    points: prediction.points,
    status: prediction.status.toLowerCase(),
    scoredAt: prediction.scoredAt ? prediction.scoredAt.toISOString() : null,
    createdAt: prediction.createdAt.toISOString(),
  };
}

export async function submitPrediction({
  userId,
  matchId,
  innings: inningsNumber,
  over: overNumber,
  bucket,
}) {
  const prisma = getPrismaClient();

  const created = await prisma.$transaction(async (tx) => {
    // Lock Match first (same lock order as ball.service.js to prevent deadlocks)
    const matchRows = await tx.$queryRaw`
      SELECT id
      FROM "Match"
      WHERE id = ${matchId}
      FOR UPDATE
    `;
    if (matchRows.length === 0) {
      throw new NotFoundError(`Match "${matchId}" not found`);
    }

    const innings = await tx.innings.findUnique({
      where: {
        matchId_inningsNumber: {
          matchId,
          inningsNumber,
        },
      },
      select: { id: true },
    });
    if (!innings) {
      throw new NotFoundError(`Innings ${inningsNumber} not found for match "${matchId}"`);
    }

    const overRows = await tx.$queryRaw`
      SELECT id, status
      FROM "MatchOver"
      WHERE "inningsId" = ${innings.id} AND "overNumber" = ${overNumber}
      FOR UPDATE
    `;
    const targetOver = overRows[0];
    if (!targetOver) {
      throw new NotFoundError(`Over ${overNumber} not found for innings ${inningsNumber}`);
    }

    if (targetOver.status !== 'OPEN') {
      throw new ConflictError(
        `Predictions are locked for over ${overNumber} (status: ${targetOver.status})`
      );
    }

    try {
      return await tx.prediction.create({
        data: {
          userId,
          overId: targetOver.id,
          bucket: BUCKET_TO_PRISMA[bucket],
          status: 'PENDING',
          points: 0,
        },
      });
    } catch (err) {
      if (err?.code === 'P2002') {
        throw new ConflictError('You have already submitted a prediction for this over');
      }
      throw err;
    }
  });

  return {
    prediction: formatPredictionResponse(created, {
      matchId,
      innings: inningsNumber,
      over: overNumber,
    }),
  };
}

export async function scoreCompletedOverTx(
  tx,
  { matchId, inningsNumber, overId, overNumber, now = new Date() }
) {
  const overRows = await tx.$queryRaw`
    SELECT id, status
    FROM "MatchOver"
    WHERE id = ${overId}
    FOR UPDATE
  `;
  const over = overRows[0];
  if (!over || over.status !== 'COMPLETED') {
    return { scoredCount: 0, actualRuns: 0, updated: false };
  }

  const pendingPredictions = await tx.prediction.findMany({
    where: {
      overId,
      status: 'PENDING',
    },
  });

  if (pendingPredictions.length === 0) {
    return { scoredCount: 0, actualRuns: 0, updated: false };
  }

  const actualRuns = await calculateOverRuns(overId, tx);
  const actualBucket = classifyRunsBucket(actualRuns);

  for (const pred of pendingPredictions) {
    const predictedBucket = PRISMA_TO_BUCKET[pred.bucket];
    const points = scorePrediction(predictedBucket, actualRuns);

    await tx.prediction.update({
      where: { id: pred.id },
      data: {
        status: 'SCORED',
        points,
        scoredAt: now,
      },
    });
  }

  await tx.outboxEvent.upsert({
    where: {
      eventKey: `leaderboard:${matchId}:${inningsNumber}:${overNumber}`,
    },
    update: {},
    create: {
      eventKey: `leaderboard:${matchId}:${inningsNumber}:${overNumber}`,
      aggregateType: 'LEADERBOARD',
      aggregateId: matchId,
      aggregateSeq: null,
      eventType: 'leaderboard.updated',
      status: 'PENDING',
      payload: {
        type: 'leaderboard',
        matchId,
        innings: inningsNumber,
        over: overNumber,
        actualRuns,
        actualBucket,
      },
    },
  });

  return {
    scoredCount: pendingPredictions.length,
    actualRuns,
    actualBucket,
    updated: true,
  };
}

export async function scoreCompletedOver(overId) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const over = await tx.matchOver.findUnique({
      where: { id: overId },
      include: {
        innings: { select: { inningsNumber: true } },
      },
    });
    if (!over) {
      throw new NotFoundError(`MatchOver "${overId}" not found`);
    }
    return scoreCompletedOverTx(tx, {
      matchId: over.matchId,
      inningsNumber: over.innings.inningsNumber,
      overId: over.id,
      overNumber: over.overNumber,
    });
  });
}

export async function voidCancelledOversTx(tx, { inningsId }) {
  const cancelledOvers = await tx.matchOver.findMany({
    where: {
      inningsId,
      status: 'CANCELLED',
    },
    select: { id: true },
  });

  if (cancelledOvers.length === 0) {
    return 0;
  }

  const cancelledIds = cancelledOvers.map((o) => o.id);
  const result = await tx.prediction.updateMany({
    where: {
      overId: { in: cancelledIds },
      status: 'PENDING',
    },
    data: {
      status: 'VOID',
      points: 0,
      scoredAt: null,
    },
  });

  return result.count;
}

export async function getMatchLeaderboard(matchId) {
  const match = await findMatchById(matchId);
  if (!match) {
    throw new NotFoundError(`Match "${matchId}" not found`);
  }

  const leaderboard = await getLeaderboardByMatch(matchId);
  return { leaderboard };
}
