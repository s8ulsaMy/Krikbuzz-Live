import { recordSimulatedDelivery } from '../services/ball.service.js';

export async function runSimulatorTick({ matchId, logger, rng = Math.random }) {
  const result = await recordSimulatedDelivery(matchId, { rng });

  if (result.skipped) {
    logger?.debug('Simulator tick skipped', {
      matchId,
      status: result.status,
    });
    return { committed: false, result };
  }

  logger?.info('Simulated ball committed', {
    matchId,
    seq: result.ball.seq,
    over: result.ball.overNumber,
    delivery: result.ball.deliveryNumber,
    totalRuns: result.ball.totalRuns,
    isWicket: result.ball.isWicket,
  });

  return { committed: true, result };
}
