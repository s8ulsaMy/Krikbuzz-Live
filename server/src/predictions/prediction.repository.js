import { getPrismaClient } from '../config/prisma.js';

export async function calculateOverRuns(overId, tx = getPrismaClient()) {
  const agg = await tx.ball.aggregate({
    where: { overId },
    _sum: {
      totalRuns: true,
    },
  });
  return agg._sum.totalRuns ?? 0;
}

export async function getLeaderboardByMatch(matchId) {
  const prisma = getPrismaClient();
  const rows = await prisma.$queryRaw`
    SELECT
      u.id AS "userId",
      u.name AS "name",
      COALESCE(SUM(p.points), 0)::int AS "points",
      COUNT(*) FILTER (WHERE p.points = 10)::int AS "correctPredictions",
      COUNT(*)::int AS "completedPredictions"
    FROM "Prediction" p
    INNER JOIN "MatchOver" mo ON mo.id = p."overId"
    INNER JOIN "User" u ON u.id = p."userId"
    WHERE mo."matchId" = ${matchId}
      AND p.status = 'SCORED'
    GROUP BY u.id, u.name
    ORDER BY "points" DESC, "correctPredictions" DESC, "completedPredictions" DESC, u.id ASC
  `;

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.userId,
    name: row.name,
    points: row.points,
    correctPredictions: row.correctPredictions,
    completedPredictions: row.completedPredictions,
  }));
}
