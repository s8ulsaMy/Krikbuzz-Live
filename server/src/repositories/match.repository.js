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

export function findMatchScorecardById(id) {
  const prisma = getPrismaClient();
  return prisma.match.findUnique({
    where: { id },
    include: {
      homeTeam: {
        select: {
          id: true,
          name: true,
          shortName: true,
          code: true,
          players: {
            orderBy: { battingOrder: 'asc' },
            select: { id: true, name: true, role: true, battingOrder: true, teamId: true },
          },
        },
      },
      awayTeam: {
        select: {
          id: true,
          name: true,
          shortName: true,
          code: true,
          players: {
            orderBy: { battingOrder: 'asc' },
            select: { id: true, name: true, role: true, battingOrder: true, teamId: true },
          },
        },
      },
      innings: {
        orderBy: { inningsNumber: 'asc' },
        include: {
          battingTeam: { select: { id: true, name: true, shortName: true, code: true } },
          bowlingTeam: { select: { id: true, name: true, shortName: true, code: true } },
          overs: {
            orderBy: { overNumber: 'asc' },
            select: {
              id: true,
              overNumber: true,
              status: true,
              totalRuns: true,
              legalBalls: true,
            },
          },
          balls: {
            orderBy: { seq: 'asc' },
            select: {
              id: true,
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
            },
          },
        },
      },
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
