import { getPrismaClient } from '../config/prisma.js';

export function findBallsSince(matchId, since = 0) {
  const prisma = getPrismaClient();
  return prisma.ball.findMany({
    where: {
      matchId,
      seq: { gt: since },
    },
    orderBy: { seq: 'asc' },
    select: {
      id: true,
      matchId: true,
      inningsId: true,
      overId: true,
      seq: true,
      overNumber: true,
      deliveryNumber: true,
      legalBallNumber: true,
      strikerId: true,
      nonStrikerId: true,
      bowlerId: true,
      dismissedPlayerId: true,
      batterRuns: true,
      extraRuns: true,
      totalRuns: true,
      extraType: true,
      isLegal: true,
      isWicket: true,
      wicketType: true,
      createdAt: true,
    },
  });
}
