import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/prisma.js';
import { createLogger } from '../utils/logger.js';
import { acquireProducerLock, DEFAULT_SIMULATOR_LOCK_ID } from './simulator.lock.js';
import { createDeadlineScheduler } from './simulator.scheduler.js';
import { runSimulatorTick } from './simulator.service.js';

export async function startSimulatorWorker({
  matchId = env.SIMULATOR_MATCH_ID,
  intervalMs = env.SIMULATOR_INTERVAL_MS,
  lockId = DEFAULT_SIMULATOR_LOCK_ID,
  connectionString = env.WORKER_DATABASE_URL || env.DIRECT_URL || env.DATABASE_URL,
  enabled = env.SIMULATOR_ENABLED,
  disconnectOnStop = true,
  logger = createLogger(env.LOG_LEVEL),
  rng = Math.random,
} = {}) {
  if (!enabled) {
    logger.info('Simulator disabled via SIMULATOR_ENABLED=false; exiting cleanly');
    return { started: false, acquired: false, stop: async () => {} };
  }

  await connectDatabase();

  const lock = await acquireProducerLock(connectionString, lockId);
  if (!lock.acquired) {
    logger.info('Another simulator producer already holds the advisory lock; exiting cleanly', {
      matchId,
      lockId,
    });
    await disconnectDatabase();
    return { started: false, acquired: false, stop: async () => {} };
  }

  logger.info('Simulator producer lock acquired; starting scheduler', {
    matchId,
    intervalMs,
    lockId,
  });

  const scheduler = createDeadlineScheduler({
    intervalMs,
    maxAllowedGapMs: 3000,
    safetyMarginMs: 200,
    logger,
    onTick: () => runSimulatorTick({ matchId, logger, rng }),
  });

  scheduler.start();

  let stopped = false;
  const stop = async (signal = 'STOP') => {
    if (stopped) return;
    stopped = true;
    logger.info(`Stopping simulator worker (${signal})...`);
    await scheduler.stop();
    await lock.release();
    if (disconnectOnStop) {
      await disconnectDatabase();
    }
    logger.info('Simulator worker stopped cleanly');
  };

  return {
    started: true,
    acquired: true,
    scheduler,
    stop,
  };
}

const isDirectExecution = process.argv[1]?.endsWith('simulator.worker.js');
if (isDirectExecution) {
  let worker = null;

  const handleSignal = async (signal) => {
    try {
      if (worker) {
        await worker.stop(signal);
      }
      process.exit(0);
    } catch {
      process.exit(1);
    }
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));

  try {
    worker = await startSimulatorWorker();
    if (!worker.started) {
      process.exit(0);
    }
  } catch (err) {
    console.error('Simulator worker failed to start:', err.message);
    await disconnectDatabase().catch(() => {});
    process.exit(1);
  }
}
