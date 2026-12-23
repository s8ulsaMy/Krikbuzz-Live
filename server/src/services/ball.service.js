import { getPrismaClient } from '../config/prisma.js';
import { MAX_OVERS_PER_INNINGS } from '../cricket/delivery.constants.js';
import { generateDelivery } from '../cricket/delivery.generator.js';
import { validateDelivery } from '../cricket/delivery.validator.js';
import { applyDeliveryToInnings } from '../cricket/innings.engine.js';
import { applyDeliveryToOver } from '../cricket/over.engine.js';
import { selectNextBowler } from '../cricket/player.engine.js';
import {
  scoreCompletedOverTx,
  voidCancelledOversTx,
} from '../predictions/prediction.service.js';
import { NotFoundError } from '../utils/errors.js';

const MAX_TX_RETRIES = 5;

function isRetryableTxError(err) {
  return (
    err?.code === 'P2034' ||
    err?.meta?.code === '40001' ||
    err?.meta?.code === '40P01'
  );
}

export async function recordSimulatedDelivery(
  matchId,
  { rng = Math.random, deliveryOverride = null } = {}
) {
  const prisma = getPrismaClient();

  for (let attempt = 1; attempt <= MAX_TX_RETRIES; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const lockedRows = await tx.$queryRaw`
            SELECT id, status, "currentInnings", "lastBallSeq", "homeTeamId", "awayTeamId"
            FROM "Match"
            WHERE id = ${matchId}
            FOR UPDATE
          `;

          const match = lockedRows[0];
          if (!match) {
            throw new NotFoundError(`Match "${matchId}" not found`);
          }

          if (match.status !== 'LIVE') {
            return {
              skipped: true,
              status: match.status,
              matchId: match.id,
            };
          }

          const innings = await tx.innings.findUniqueOrThrow({
            where: {
              matchId_inningsNumber: {
                matchId: match.id,
                inningsNumber: match.currentInnings,
              },
            },
          });

          const [battingPlayers, bowlingPlayers] = await Promise.all([
            tx.player.findMany({
              where: { teamId: innings.battingTeamId },
              orderBy: { battingOrder: 'asc' },
            }),
            tx.player.findMany({
              where: { teamId: innings.bowlingTeamId },
              orderBy: { battingOrder: 'asc' },
            }),
          ]);

          let activeOver = await tx.matchOver.findFirst({
            where: {
              inningsId: innings.id,
              status: { in: ['IN_PROGRESS', 'OPEN'] },
            },
            orderBy: { overNumber: 'asc' },
          });

          if (!activeOver) {
            throw new Error(`No active or open over found for innings ${innings.id}`);
          }

          const now = new Date();
          if (activeOver.status === 'OPEN') {
            activeOver = await tx.matchOver.update({
              where: { id: activeOver.id },
              data: {
                status: 'IN_PROGRESS',
                startedAt: activeOver.startedAt ?? now,
              },
            });

            if (activeOver.overNumber < MAX_OVERS_PER_INNINGS) {
              await tx.matchOver.upsert({
                where: {
                  inningsId_overNumber: {
                    inningsId: innings.id,
                    overNumber: activeOver.overNumber + 1,
                  },
                },
                update: {},
                create: {
                  matchId: match.id,
                  inningsId: innings.id,
                  overNumber: activeOver.overNumber + 1,
                  status: 'OPEN',
                  totalRuns: 0,
                  legalBalls: 0,
                },
              });
            }
          }

          const physicalCount = await tx.ball.count({
            where: { overId: activeOver.id },
          });
          const deliveryNumber = physicalCount + 1;

          const delivery = deliveryOverride
            ? {
                strikerId: innings.strikerId,
                nonStrikerId: innings.nonStrikerId,
                bowlerId: innings.currentBowlerId,
                ...deliveryOverride,
              }
            : generateDelivery({
                rng,
                strikerId: innings.strikerId,
                nonStrikerId: innings.nonStrikerId,
                bowlerId: innings.currentBowlerId,
              });

          validateDelivery(delivery, innings);

          const nextSeq = match.lastBallSeq + 1;
          const legalBallNumber = delivery.isLegal ? activeOver.legalBalls + 1 : null;

          const overUpdate = applyDeliveryToOver({
            over: activeOver,
            delivery,
          });

          const inningsUpdate = applyDeliveryToInnings({
            innings,
            delivery,
            overCompleted: overUpdate.isOverCompleted,
            currentOverNumber: activeOver.overNumber,
            battingPlayers,
            bowlingPlayers,
          });

          const ball = await tx.ball.create({
            data: {
              matchId: match.id,
              inningsId: innings.id,
              overId: activeOver.id,
              seq: nextSeq,
              overNumber: activeOver.overNumber,
              deliveryNumber,
              legalBallNumber,
              strikerId: delivery.strikerId,
              nonStrikerId: delivery.nonStrikerId,
              bowlerId: delivery.bowlerId,
              dismissedPlayerId: delivery.dismissedPlayerId ?? null,
              batterRuns: delivery.batterRuns,
              extraRuns: delivery.extraRuns,
              totalRuns: delivery.totalRuns,
              extraType: delivery.extraType ?? null,
              isLegal: delivery.isLegal,
              isWicket: delivery.isWicket,
              wicketType: delivery.wicketType ?? null,
            },
          });

          await tx.matchOver.update({
            where: { id: activeOver.id },
            data: {
              totalRuns: overUpdate.totalRuns,
              legalBalls: overUpdate.legalBalls,
              status: inningsUpdate.inningsCompleted ? 'COMPLETED' : overUpdate.status,
              completedAt:
                overUpdate.isOverCompleted || inningsUpdate.inningsCompleted ? now : null,
            },
          });

          if (overUpdate.isOverCompleted || inningsUpdate.inningsCompleted) {
            await scoreCompletedOverTx(tx, {
              matchId: match.id,
              inningsNumber: innings.inningsNumber,
              overId: activeOver.id,
              overNumber: activeOver.overNumber,
              now,
            });
          }

          await tx.innings.update({
            where: { id: innings.id },
            data: {
              runs: inningsUpdate.runs,
              wickets: inningsUpdate.wickets,
              legalBalls: inningsUpdate.legalBalls,
              strikerId: inningsUpdate.strikerId,
              nonStrikerId: inningsUpdate.nonStrikerId,
              nextBatterOrder: inningsUpdate.nextBatterOrder,
              currentBowlerId: inningsUpdate.currentBowlerId,
              status: inningsUpdate.status,
              completedAt: inningsUpdate.inningsCompleted ? now : null,
            },
          });

          let nextInningsNumber = match.currentInnings;

          if (inningsUpdate.inningsCompleted) {
            await tx.matchOver.updateMany({
              where: {
                inningsId: innings.id,
                status: 'OPEN',
              },
              data: {
                status: 'CANCELLED',
              },
            });

            await voidCancelledOversTx(tx, { inningsId: innings.id });

            nextInningsNumber = match.currentInnings + 1;
            const nextBattingTeamId = innings.bowlingTeamId;
            const nextBowlingTeamId = innings.battingTeamId;
            const nextBattingPlayers = bowlingPlayers;
            const nextBowlingPlayers = battingPlayers;

            const openingBowlerId = selectNextBowler({
              bowlingPlayers: nextBowlingPlayers,
              previousBowlerId: null,
              nextOverNumber: 1,
            });

            const nextInnings = await tx.innings.create({
              data: {
                matchId: match.id,
                inningsNumber: nextInningsNumber,
                battingTeamId: nextBattingTeamId,
                bowlingTeamId: nextBowlingTeamId,
                status: 'IN_PROGRESS',
                runs: 0,
                wickets: 0,
                legalBalls: 0,
                strikerId: nextBattingPlayers[0].id,
                nonStrikerId: nextBattingPlayers[1].id,
                currentBowlerId: openingBowlerId,
                nextBatterOrder: 3,
                startedAt: now,
              },
            });

            await tx.matchOver.create({
              data: {
                matchId: match.id,
                inningsId: nextInnings.id,
                overNumber: 1,
                status: 'OPEN',
                totalRuns: 0,
                legalBalls: 0,
              },
            });
          }

          await tx.match.update({
            where: { id: match.id },
            data: {
              lastBallSeq: nextSeq,
              currentInnings: nextInningsNumber,
            },
          });

          await tx.outboxEvent.create({
            data: {
              eventKey: `ball:${match.id}:${nextSeq}`,
              aggregateType: 'MATCH',
              aggregateId: match.id,
              aggregateSeq: nextSeq,
              eventType: 'ball.created',
              status: 'PENDING',
              payload: {
                type: 'ball',
                matchId: match.id,
                seq: nextSeq,
                innings: innings.inningsNumber,
                over: activeOver.overNumber,
                delivery: deliveryNumber,
                legalBallNumber,
                batterRuns: ball.batterRuns,
                extraRuns: ball.extraRuns,
                totalRuns: ball.totalRuns,
                isLegal: ball.isLegal,
                isWicket: ball.isWicket,
                extraType: ball.extraType,
                wicketType: ball.wicketType,
                strikerId: ball.strikerId,
                bowlerId: ball.bowlerId,
                createdAt: ball.createdAt.toISOString(),
              },
            },
          });

          await tx.commentary.create({
            data: {
              ballId: ball.id,
              status: 'PENDING',
            },
          });

          return {
            skipped: false,
            ball,
            inningsCompleted: inningsUpdate.inningsCompleted,
            overCompleted: overUpdate.isOverCompleted,
          };
        },
        {
          isolationLevel: 'ReadCommitted',
        }
      );
    } catch (err) {
      if (attempt < MAX_TX_RETRIES && isRetryableTxError(err)) {
        continue;
      }
      throw err;
    }
  }
}
