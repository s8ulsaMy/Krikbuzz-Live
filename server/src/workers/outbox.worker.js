import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/prisma.js';
import { createOutboxDispatcher } from '../events/outbox-dispatcher.js';
import { createRedisPublisher } from '../events/redis.publisher.js';
import { acquireProducerLock } from '../simulator/simulator.lock.js';
import { createLogger } from '../utils/logger.js';

export async function startOutboxWorker({
  enabled = env.OUTBOX_ENABLED,
  redisEnabled = env.REDIS_ENABLED,
  redisUrl = env.REDIS_URL,
  pollIntervalMs = env.OUTBOX_POLL_INTERVAL_MS,
  maxAttempts = env.OUTBOX_MAX_ATTEMPTS,
  lockKey = env.OUTBOX_LOCK_KEY,
  connectionString = env.WORKER_DATABASE_URL || env.DIRECT_URL || env.DATABASE_URL,
  disconnectOnStop = true,
  logger = createLogger(env.LOG_LEVEL),
} = {}) {
  if (!enabled || !redisEnabled) {
    logger.info('Outbox worker disabled via configuration; exiting cleanly');
    return { started: false, acquired: false, stop: async () => {} };
  }

  await connectDatabase();

  const lock = await acquireProducerLock(connectionString, lockKey);
  if (!lock.acquired) {
    logger.info('Another outbox dispatcher already holds the advisory lock; exiting cleanly', {
      lockKey,
    });
    if (disconnectOnStop) {
      await disconnectDatabase();
    }
    return { started: false, acquired: false, stop: async () => {} };
  }

  const publisher = createRedisPublisher({ url: redisUrl, logger });
  await publisher.connect();

  const dispatcher = createOutboxDispatcher({
    publisher,
    maxAttempts,
    logger,
  });

  logger.info('Outbox dispatcher lock acquired; polling started', {
    lockKey,
    pollIntervalMs,
  });

  let stopped = false;
  let timer = null;
  let inFlight = null;

  const scheduleNext = (delayMs) => {
    if (stopped) return;
    timer = setTimeout(pollOnce, Math.max(0, delayMs));
    timer.unref?.();
  };

  const pollOnce = async () => {
    if (stopped || inFlight) return;
    const start = Date.now();
    inFlight = (async () => {
      try {
        const res = await dispatcher.dispatchOnce();
        // If a full batch was claimed, drain immediately without waiting
        const nextDelay = res.claimed >= 50 ? 0 : Math.max(0, pollIntervalMs - (Date.now() - start));
        return nextDelay;
      } catch (err) {
        logger.error('Outbox poll cycle failed', { message: err.message });
        return pollIntervalMs;
      } finally {
        inFlight = null;
      }
    })();

    const nextDelay = await inFlight;
    if (!stopped) {
      scheduleNext(nextDelay);
    }
  };

  scheduleNext(0);

  const stop = async (signal = 'STOP') => {
    if (stopped) return;
    stopped = true;
    logger.info(`Stopping outbox worker (${signal})...`);
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlight) {
      await inFlight;
    }
    await publisher.close();
    await lock.release();
    if (disconnectOnStop) {
      await disconnectDatabase();
    }
    logger.info('Outbox worker stopped cleanly');
  };

  return {
    started: true,
    acquired: true,
    dispatcher,
    stop,
  };
}

const isDirectExecution = process.argv[1]?.endsWith('outbox.worker.js');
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
    worker = await startOutboxWorker();
    if (!worker.started) {
      process.exit(0);
    }
  } catch (err) {
    console.error('Outbox worker failed to start:', err.message);
    await disconnectDatabase().catch(() => {});
    process.exit(1);
  }
}
