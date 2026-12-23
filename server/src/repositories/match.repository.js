import { getPrismaClient } from '../config/prisma.js';

export function findAllMatches() {
  const prisma = getPrismaClient();
  return prisma.match.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      homeTeam: {
        select: { id: true, name: true, shortName: true, code: true },
      },
      awayTeam: {
        select: { id: true, name: true, shortName: true, code: true },
      },
      innings: {
        orderBy: { inningsNumber: 'desc' },
        take: 1,
        include: {
          battingTeam: { select: { id: true, name: true, shortName: true, code: true } },
          bowlingTeam: { select: { id: true, name: true, shortName: true, code: true } },
        },
      },
    },
  });
}

export function findMatchById(id) {
  const prisma = getPrismaClient();
  return prisma.match.findUnique({
    where: { id },
    include: {
      homeTeam: { select: { id: true, name: true, shortName: true, code: true } },
      awayTeam: { select: { id: true, name: true, shortName: true, code: true } },
    },
  });
}

export function updateMatchStatus(id, status) {
  const prisma = getPrismaClient();
  return prisma.match.update({
    where: { id },
    data: { status },
    select: {
      id: true,
      title: true,
      status: true,
      currentInnings: true,
      lastBallSeq: true,
      updatedAt: true,
    },
  });
}
