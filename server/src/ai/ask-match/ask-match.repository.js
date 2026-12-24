import { getPrismaClient } from '../../config/prisma.js';
import { calculateRunRate, formatOvers } from '../../cricket/cricket.utils.js';

export async function resolveTargetInnings(matchId, requestedInningsNumber = null) {
  const prisma = getPrismaClient();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true, title: true, currentInnings: true, status: true },
  });
  if (!match) return null;

  const targetNum = requestedInningsNumber ?? match.currentInnings;
  let innings = await prisma.innings.findUnique({
    where: {
      matchId_inningsNumber: {
        matchId,
        inningsNumber: targetNum,
      },
    },
    include: {
      battingTeam: { select: { name: true, shortName: true } },
      bowlingTeam: { select: { name: true, shortName: true } },
    },
  });

  if (!innings && requestedInningsNumber === null) {
    innings = await prisma.innings.findFirst({
      where: { matchId },
      orderBy: { inningsNumber: 'desc' },
      include: {
        battingTeam: { select: { name: true, shortName: true } },
        bowlingTeam: { select: { name: true, shortName: true } },
      },
    });
  }

  return { match, innings };
}

export async function fetchMatchFactsForIntent({
  matchId,
  intent,
  inningsNumber = null,
  overNumber = null,
}) {
  const prisma = getPrismaClient();
  const resolved = await resolveTargetInnings(matchId, inningsNumber);
  if (!resolved) return { matchFound: false };

  const { match, innings } = resolved;
  if (!innings) {
    return {
      matchFound: true,
      hasInnings: false,
      hasDeliveries: false,
      matchTitle: match.title,
    };
  }

  const ballCount = await prisma.ball.count({ where: { inningsId: innings.id } });
  const base = {
    matchFound: true,
    hasInnings: true,
    hasDeliveries: ballCount > 0,
    inningsNumber: innings.inningsNumber,
    battingTeam: innings.battingTeam.name,
    bowlingTeam: innings.bowlingTeam.name,
    runs: innings.runs,
    wickets: innings.wickets,
    legalBalls: innings.legalBalls,
    overs: formatOvers(innings.legalBalls),
    runRate: calculateRunRate(innings.runs, innings.legalBalls),
  };

  if (ballCount === 0) {
    return base;
  }

  if (intent === 'TOP_SCORER') {
    const rows = await prisma.$queryRaw`
      SELECT p.id AS "playerId", p.name AS "name", COALESCE(SUM(b."batterRuns"), 0)::int AS "runs"
      FROM "Ball" b
      INNER JOIN "Player" p ON p.id = b."strikerId"
      WHERE b."inningsId" = ${innings.id}
      GROUP BY p.id, p.name
      ORDER BY "runs" DESC, p.id ASC
      LIMIT 1
    `;
    const top = rows[0] || null;
    return {
      ...base,
      'topScorer.name': top?.name ?? null,
      'topScorer.runs': top?.runs ?? null,
    };
  }

  if (intent === 'TOP_WICKET_TAKER') {
    const rows = await prisma.$queryRaw`
      SELECT p.id AS "playerId", p.name AS "name", COUNT(*)::int AS "wickets"
      FROM "Ball" b
      INNER JOIN "Player" p ON p.id = b."bowlerId"
      WHERE b."inningsId" = ${innings.id}
        AND b."isWicket" = true
        AND b."wicketType" <> 'RUN_OUT'
      GROUP BY p.id, p.name
      ORDER BY "wickets" DESC, p.id ASC
      LIMIT 1
    `;
    const top = rows[0] || null;
    return {
      ...base,
      'topWicketTaker.name': top?.name ?? null,
      'topWicketTaker.wickets': top?.wickets ?? null,
    };
  }

  if (intent === 'RUNS_IN_OVER') {
    if (!overNumber) {
      return { ...base, overFound: false };
    }
    const over = await prisma.matchOver.findUnique({
      where: {
        inningsId_overNumber: {
          inningsId: innings.id,
          overNumber,
        },
      },
    });
    if (!over) {
      return { ...base, overFound: false, requestedOver: overNumber };
    }
    const sumAgg = await prisma.ball.aggregate({
      where: { overId: over.id },
      _sum: { totalRuns: true },
    });
    return {
      ...base,
      overFound: true,
      overNumber: over.overNumber,
      overRuns: sumAgg._sum.totalRuns ?? 0,
      overStatus: over.status,
    };
  }

  if (intent === 'LAST_OVER_RUNS') {
    const lastCompleted = await prisma.matchOver.findFirst({
      where: {
        inningsId: innings.id,
        status: 'COMPLETED',
      },
      orderBy: { overNumber: 'desc' },
    });
    if (!lastCompleted) {
      return { ...base, hasCompletedOver: false };
    }
    const sumAgg = await prisma.ball.aggregate({
      where: { overId: lastCompleted.id },
      _sum: { totalRuns: true },
    });
    return {
      ...base,
      hasCompletedOver: true,
      lastOverNumber: lastCompleted.overNumber,
      lastOverRuns: sumAgg._sum.totalRuns ?? 0,
    };
  }

  if (intent === 'BOUNDARIES') {
    const [fours, sixes] = await Promise.all([
      prisma.ball.count({ where: { inningsId: innings.id, batterRuns: 4 } }),
      prisma.ball.count({ where: { inningsId: innings.id, batterRuns: 6 } }),
    ]);
    return {
      ...base,
      fours,
      sixes,
      totalBoundaries: fours + sixes,
    };
  }

  if (intent === 'EXTRAS') {
    const grouped = await prisma.ball.groupBy({
      by: ['extraType'],
      where: { inningsId: innings.id, extraRuns: { gt: 0 } },
      _sum: { extraRuns: true },
    });
    const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalties: 0, totalExtras: 0 };
    for (const g of grouped) {
      const amt = g._sum.extraRuns ?? 0;
      extras.totalExtras += amt;
      if (g.extraType === 'WIDE') extras.wides += amt;
      else if (g.extraType === 'NO_BALL') extras.noBalls += amt;
      else if (g.extraType === 'BYE') extras.byes += amt;
      else if (g.extraType === 'LEG_BYE') extras.legByes += amt;
      else if (g.extraType === 'PENALTY') extras.penalties += amt;
    }
    return { ...base, ...extras };
  }

  return base;
}
