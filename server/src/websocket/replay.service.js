import { getPrismaClient } from '../config/prisma.js';
import { DEFAULT_REPLAY_BATCH_SIZE } from './websocket.constants.js';

export async function getMatchHighWaterMark(matchId) {
  const prisma = getPrismaClient();
  return prisma.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      lastBallSeq: true,
      lastChatSeq: true,
      status: true,
    },
  });
}

export async function fetchBallsBatch({
  matchId,
  afterSeq,
  maxSeq = null,
  batchSize = DEFAULT_REPLAY_BATCH_SIZE,
}) {
  const prisma = getPrismaClient();
  const seqFilter = maxSeq !== null ? { gt: afterSeq, lte: maxSeq } : { gt: afterSeq };

  return prisma.ball.findMany({
    where: {
      matchId,
      seq: seqFilter,
    },
    orderBy: { seq: 'asc' },
    take: batchSize,
    select: {
      seq: true,
      matchId: true,
      overNumber: true,
      deliveryNumber: true,
      batterRuns: true,
      extraRuns: true,
      totalRuns: true,
      isLegal: true,
      isWicket: true,
      extraType: true,
      wicketType: true,
      strikerId: true,
      bowlerId: true,
      createdAt: true,
      innings: {
        select: {
          inningsNumber: true,
        },
      },
    },
  });
}

export function formatBallWsEvent(ball) {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    innings: ball.innings?.inningsNumber ?? ball.inningsNumber ?? 1,
    over: ball.overNumber,
    delivery: ball.deliveryNumber,
    batterRuns: ball.batterRuns,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    isLegal: ball.isLegal,
    isWicket: ball.isWicket,
    extraType: ball.extraType ?? null,
    wicketType: ball.wicketType ?? null,
    strikerId: ball.strikerId,
    bowlerId: ball.bowlerId,
    createdAt: ball.createdAt instanceof Date ? ball.createdAt.toISOString() : ball.createdAt,
  };
}
